package lib

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"
)

// ChatMessage is one message in an OpenAI chat completions conversation. Tool fields
// are only set on assistant messages that request tool calls, and on the "tool" role
// messages that answer them.
type ChatMessage struct {
	Role       string     `json:"role"` // "system" | "user" | "assistant" | "tool"
	Content    string     `json:"content,omitempty"`
	ToolCalls  []ToolCall `json:"tool_calls,omitempty"`
	ToolCallID string     `json:"tool_call_id,omitempty"` // a "tool" message answers this call
}

// ToolCall is the model's request to run one function.
type ToolCall struct {
	ID       string `json:"id"`
	Type     string `json:"type"` // "function"
	Function struct {
		Name      string `json:"name"`
		Arguments string `json:"arguments"` // JSON-encoded string
	} `json:"function"`
}

// ToolDefinition advertises one callable function to the model.
type ToolDefinition struct {
	Type     string       `json:"type"` // "function"
	Function ToolFunction `json:"function"`
}

type ToolFunction struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Parameters  json.RawMessage `json:"parameters"` // JSON Schema
}

const openAIChatURL = "https://api.openai.com/v1/chat/completions"
const openAIInputTokensURL = "https://api.openai.com/v1/responses/input_tokens"
const openAIModel = "gpt-5.4-mini"
const ChatContextWindow = 400000

// tool-call loops multiply round trips — 120s cap so a hung call can't pin a goroutine.
var openAIClient = &http.Client{Timeout: 120 * time.Second}

type chatCompletionRequest struct {
	Model           string           `json:"model"`
	Messages        []ChatMessage    `json:"messages"`
	Tools           []ToolDefinition `json:"tools,omitempty"`
	ReasoningEffort string           `json:"reasoning_effort"`
}

type chatCompletionResponse struct {
	Choices []struct {
		Message ChatMessage `json:"message"`
	} `json:"choices"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

// CountChatInput estimates the next Chat Completions input using the equivalent
// Responses API request. The two endpoints can have different framing overhead.
func CountChatInput(ctx context.Context, messages []ChatMessage, tools []ToolDefinition) (int, error) {
	apiKey := os.Getenv("OPENAI_API_KEY")
	if apiKey == "" {
		return 0, fmt.Errorf("OPENAI_API_KEY is not set")
	}
	type responseTool struct {
		Type        string          `json:"type"`
		Name        string          `json:"name"`
		Description string          `json:"description"`
		Parameters  json.RawMessage `json:"parameters"`
		Strict      bool            `json:"strict"`
	}
	responseTools := make([]responseTool, 0, len(tools))
	for _, tool := range tools {
		responseTools = append(responseTools, responseTool{tool.Type, tool.Function.Name, tool.Function.Description, tool.Function.Parameters, false})
	}
	body, err := json.Marshal(struct {
		Model string         `json:"model"`
		Input []ChatMessage  `json:"input"`
		Tools []responseTool `json:"tools,omitempty"`
	}{openAIModel, messages, responseTools})
	if err != nil {
		return 0, fmt.Errorf("could not encode token count request: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, openAIInputTokensURL, bytes.NewReader(body))
	if err != nil {
		return 0, fmt.Errorf("could not build token count request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+apiKey)
	res, err := openAIClient.Do(req)
	if err != nil {
		return 0, fmt.Errorf("could not reach OpenAI: %w", err)
	}
	defer res.Body.Close()
	var parsed struct {
		InputTokens *int `json:"input_tokens"`
		Error       *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.NewDecoder(res.Body).Decode(&parsed); err != nil {
		return 0, fmt.Errorf("could not parse token count response (status %d): %w", res.StatusCode, err)
	}
	if parsed.Error != nil {
		return 0, fmt.Errorf("OpenAI error: %s", parsed.Error.Message)
	}
	if res.StatusCode != http.StatusOK || parsed.InputTokens == nil || *parsed.InputTokens < 0 {
		return 0, fmt.Errorf("invalid token count response (status %d)", res.StatusCode)
	}
	return *parsed.InputTokens, nil
}

/**************************************************************************************
* ChatCompletion sends the conversation to OpenAI's chat completions API and returns
* the assistant's reply message — either final text (Content) or one or more ToolCalls
* the caller must execute and feed back as "tool" messages. OPENAI_API_KEY must be set
* (docker-compose passes it through) — a missing key is a clear, actionable error.
**************************************************************************************/
func ChatCompletion(messages []ChatMessage, tools []ToolDefinition) (ChatMessage, error) {
	apiKey := os.Getenv("OPENAI_API_KEY")
	if apiKey == "" {
		return ChatMessage{}, fmt.Errorf("OPENAI_API_KEY is not set")
	}

	// GPT-5.4 Chat Completions supports function calling with reasoning disabled.
	body, err := json.Marshal(chatCompletionRequest{Model: openAIModel, Messages: messages, Tools: tools, ReasoningEffort: "none"})
	if err != nil {
		return ChatMessage{}, fmt.Errorf("could not encode chat request: %w", err)
	}

	req, err := http.NewRequest(http.MethodPost, openAIChatURL, bytes.NewReader(body))
	if err != nil {
		return ChatMessage{}, fmt.Errorf("could not build chat request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+apiKey)

	res, err := openAIClient.Do(req)
	if err != nil {
		return ChatMessage{}, fmt.Errorf("could not reach OpenAI: %w", err)
	}
	defer res.Body.Close()

	resBody, err := io.ReadAll(res.Body)
	if err != nil {
		return ChatMessage{}, fmt.Errorf("could not read OpenAI response: %w", err)
	}

	var parsed chatCompletionResponse
	if err := json.Unmarshal(resBody, &parsed); err != nil {
		return ChatMessage{}, fmt.Errorf("could not parse OpenAI response (status %d): %w", res.StatusCode, err)
	}
	if parsed.Error != nil {
		return ChatMessage{}, fmt.Errorf("OpenAI error: %s", parsed.Error.Message)
	}
	if res.StatusCode != http.StatusOK {
		return ChatMessage{}, fmt.Errorf("OpenAI returned status %d", res.StatusCode)
	}
	if len(parsed.Choices) == 0 {
		return ChatMessage{}, fmt.Errorf("OpenAI returned no choices")
	}

	return parsed.Choices[0].Message, nil
}
