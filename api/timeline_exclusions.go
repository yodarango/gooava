package api

import (
	"encoding/json"
	"fmt"
	"gooava/constants"
	"gooava/internal/models"
	"net/http"
	"time"
)

func ListTimelineExclusions(w http.ResponseWriter, r *http.Request) {
	var response models.HttpResponse
	user, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		response.Error = "Authentication required"
		response.Send(w)
		return
	}
	exclusions, err := models.ListTimelineExclusions(user.Id)
	if err != nil {
		response.Error = fmt.Sprintf("%v", err)
		response.Send(w)
		return
	}
	response.Data = exclusions
	response.Success = true
	response.Send(w)
}

func ExcludeTimelineOccurrence(w http.ResponseWriter, r *http.Request) {
	var response models.HttpResponse
	user, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		response.Error = "Authentication required"
		response.Send(w)
		return
	}
	var item models.TimelineExclusion
	if err := json.NewDecoder(r.Body).Decode(&item); err != nil ||
		!incomeDatePattern.MatchString(item.OccurredOn) ||
		(item.Kind != "manual" && item.Kind != "income" && item.Kind != "expense") ||
		(item.Kind == "manual" && item.SourceID != 0) ||
		(item.Kind != "manual" && item.SourceID <= 0) {
		response.Error = "A valid timeline item and date are required"
		response.Send(w)
		return
	}
	if _, err := time.Parse("2006-01-02", item.OccurredOn); err != nil {
		response.Error = "A valid timeline date is required"
		response.Send(w)
		return
	}
	if err := models.ExcludeTimelineOccurrence(user.Id, item); err != nil {
		response.Error = fmt.Sprintf("%v", err)
		response.Send(w)
		return
	}
	response.Data = map[string]string{"message": "Timeline item removed"}
	response.Success = true
	response.Send(w)
}
