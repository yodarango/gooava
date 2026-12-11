/*************************************************************************************************
* Every http response sent MUST conform to this pattern.
* ***********************************************************************************
 */

package models

import (
	"encoding/json"
	"log"
	"net/http"
	"runtime"
)

type HttpResponse struct {
	Error   interface{} `json:"errors"`
	Data    interface{} `json:"data"`
	Success bool        `json:"success"`
}

func (h *HttpResponse) Send(w http.ResponseWriter) {
	if h.Error != nil {
		_, file, line, _ := runtime.Caller(1)
		log.Printf("ERROR API response at %s:%d: %v", file, line, h.Error)
	}
	w.Header().Set("Content-Type", "application/json")

	err := json.NewEncoder(w).Encode(h)
	if err != nil {
		log.Printf("ERROR encoding response: %v", err)
	}
}
