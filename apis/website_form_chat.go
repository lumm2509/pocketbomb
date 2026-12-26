package apis

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/lumm2509/pocketbomb/tools/router"
	"github.com/lumm2509/pocketbomb/tools/theme"
)

// Inputs of the "chat" forms: the new message and the hidden one with the previous messages of
// the conversation, that is kept only by the page of the visitor.
const (
	websiteChatMessageField = "message"
	websiteChatHistoryField = "_history"
)

const (
	websiteChatMaxMessages = 18 // previous ones
	websiteChatMaxLength   = 4000
	websiteChatMaxHistory  = 64 << 10
)

// websiteChat sends the message to the LLM profile of the form (with its rule,
// quotas and rate limits) as the current visitor and adds the answer to the conversation.
func websiteChat(e *core.WebsiteFormEvent) error {
	// note: the values of the body are inferred, e.g. as numbers
	history, input := websiteChatHistory(e.Request.PostFormValue(websiteChatHistoryField)), e.Request.PostFormValue(websiteChatMessageField)

	// the state of the errors
	setWebsiteChatMessages(e.State, history)
	e.State.Values = map[string]any{websiteChatMessageField: input}

	message := strings.TrimSpace(input)
	if message == "" || utf8.RuneCountInString(message) > websiteChatMaxLength {
		return e.BadRequestError(fmt.Sprintf("The message must have between 1 and %d characters.", websiteChatMaxLength), nil)
	}
	messages := append(history, theme.ChatMessage{Role: string(llm.RoleUser), Content: message})

	answer, err := sendWebsiteChat(e.RequestEvent, e.Form.Options[core.WebsiteFormOptionProfile], messages)
	if err != nil {
		return err
	}

	setWebsiteChatMessages(e.State, append(messages, theme.ChatMessage{Role: string(llm.RoleAssistant), Content: answer}))
	e.State.Values = nil
	e.SkipRedirect = true

	return nil
}

func setWebsiteChatMessages(state *theme.FormState, messages []theme.ChatMessage) {
	state.Messages, state.Hidden = messages, map[string]string{}
	if len(messages) == 0 {
		return
	}
	if raw, err := json.Marshal(messages); err == nil {
		state.Hidden[websiteChatHistoryField] = string(raw)
	}
}

// sendWebsiteChat returns the answer of the LLM profile.
func sendWebsiteChat(e *core.RequestEvent, profile string, messages []theme.ChatMessage) (string, error) {
	payload, err := json.Marshal(map[string]any{"messages": messages})
	if err != nil {
		return "", err
	}

	ir := &core.InternalRequest{Method: http.MethodPost, URL: "/api/llm/" + url.PathEscape(profile) + "/chat"}
	result, err := runInternalRequest(e.App, e, ir, core.RequestInfoContextDefault, map[string]string{"profile": profile}, func(e *core.RequestEvent) error {
		// the options of the chat must be missing and not empty, aka. it can't be multipart
		e.Request.Header.Set("Content-Type", "application/json")
		e.Request.ContentLength = int64(len(payload))
		e.Request.Body = &router.RereadableReadCloser{ReadCloser: io.NopCloser(bytes.NewReader(payload))}

		if err := checkLLMChatRateLimit(e); err != nil {
			return err
		}
		return llmChat(e)
	})
	if err != nil {
		return "", err
	}
	if result.Status >= 400 {
		data := struct {
			Message string `json:"message"`
		}{}
		_ = decodeWebsiteResult(result.Body, &data)
		return "", router.NewApiError(result.Status, data.Message, nil)
	}

	answer := struct {
		Text string `json:"text"`
	}{}
	if err := decodeWebsiteResult(result.Body, &answer); err != nil {
		return "", err
	}

	return answer.Text, nil
}

// websiteChatHistory returns the last valid messages. The first one is always of the user.
func websiteChatHistory(raw string) []theme.ChatMessage {
	messages := []theme.ChatMessage{}

	_ = json.Unmarshal([]byte(raw), &messages)

	messages = slices.DeleteFunc(messages, func(m theme.ChatMessage) bool {
		return m.Content == "" || (m.Role != string(llm.RoleUser) && m.Role != string(llm.RoleAssistant))
	})

	start, size := len(messages), 0
	for start > 0 && len(messages)-start < websiteChatMaxMessages {
		if size += len(messages[start-1].Content); size > websiteChatMaxHistory {
			break
		}
		start--
	}
	messages = messages[start:]
	for len(messages) > 0 && messages[0].Role != string(llm.RoleUser) {
		messages = messages[1:]
	}

	return messages
}
