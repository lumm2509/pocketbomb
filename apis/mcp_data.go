package apis

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type mcpCollectionInput struct {
	Collection string `json:"collection" jsonschema:"name or id of the collection"`
}

type mcpListRecordsInput struct {
	Collection string `json:"collection" jsonschema:"name or id of the collection"`
	Filter     string `json:"filter,omitempty" jsonschema:"PocketBase filter, e.g. status = 'active' && created > '2026-01-01'. Operators: = != > >= < <= ~ (contains) !~ and the ? prefix for the multiple values (e.g. ?=)"`
	Sort       string `json:"sort,omitempty" jsonschema:"comma separated fields with - for the descending order, e.g. -created,name"`
	Page       int    `json:"page,omitempty" jsonschema:"1 by default"`
	PerPage    int    `json:"perPage,omitempty" jsonschema:"30 by default, at most 200"`
	Fields     string `json:"fields,omitempty" jsonschema:"comma separated fields to return (all by default)"`
	Expand     string `json:"expand,omitempty" jsonschema:"comma separated relation fields to include"`
}

type mcpRecordInput struct {
	Collection string `json:"collection" jsonschema:"name or id of the collection"`
	Id         string `json:"id"`
}

type mcpCreateRecordInput struct {
	Collection string         `json:"collection" jsonschema:"name or id of the collection"`
	Data       map[string]any `json:"data" jsonschema:"field values"`
}

type mcpUpdateRecordInput struct {
	Collection string         `json:"collection" jsonschema:"name or id of the collection"`
	Id         string         `json:"id"`
	Data       map[string]any `json:"data" jsonschema:"only the changed field values"`
}

type mcpRules struct {
	ListRule   *string `json:"listRule,omitempty"`
	ViewRule   *string `json:"viewRule,omitempty"`
	CreateRule *string `json:"createRule,omitempty"`
	UpdateRule *string `json:"updateRule,omitempty"`
	DeleteRule *string `json:"deleteRule,omitempty"`
}

type mcpCreateCollectionInput struct {
	Name    string           `json:"name"`
	Type    string           `json:"type,omitempty" jsonschema:"base (default) or auth"`
	Fields  []map[string]any `json:"fields" jsonschema:"each one with name, type (text, editor, number, bool, email, url, date, autodate, select, file, relation, json, geoPoint) and the options of the type, e.g. required, values and maxSelect for select, collectionId and maxSelect for relation"`
	Indexes []string         `json:"indexes,omitempty" jsonschema:"CREATE INDEX statements"`
	Rules   mcpRules         `json:"rules,omitempty" jsonschema:"API rules as filters. An empty string allows everyone and a missing rule only the staff"`
}

type mcpUpdateCollectionInput struct {
	Collection   string           `json:"collection" jsonschema:"name or id of the collection"`
	Name         string           `json:"name,omitempty" jsonschema:"new name"`
	SetFields    []map[string]any `json:"setFields,omitempty" jsonschema:"fields to add or change, matched by name. Only the provided options are changed"`
	RemoveFields []string         `json:"removeFields,omitempty" jsonschema:"names of the fields to delete WITH THEIR DATA"`
	Indexes      []string         `json:"indexes,omitempty" jsonschema:"replaces all indexes"`
	Rules        mcpRules         `json:"rules,omitempty" jsonschema:"only the provided rules are changed"`
	StaffOnly    []string         `json:"staffOnlyRules,omitempty" jsonschema:"names of the rules to remove, aka. only the staff will have access, e.g. deleteRule"`
}

type mcpLogsInput struct {
	Filter  string `json:"filter,omitempty" jsonschema:"e.g. level > 0 or data.status >= 400"`
	Page    int    `json:"page,omitempty"`
	PerPage int    `json:"perPage,omitempty" jsonschema:"30 by default, at most 200"`
}

// mcpCollection has only the schema because the options have secrets.
type mcpCollection struct {
	Id     string          `json:"id"`
	Name   string          `json:"name"`
	Type   string          `json:"type"`
	Fields json.RawMessage `json:"fields,omitempty"`
	mcpCollectionRules
	Indexes []string `json:"indexes,omitempty"`
}

type mcpCollectionRules struct {
	ListRule   *string `json:"listRule"`
	ViewRule   *string `json:"viewRule"`
	CreateRule *string `json:"createRule"`
	UpdateRule *string `json:"updateRule"`
	DeleteRule *string `json:"deleteRule"`
}

func newMCPCollection(c *core.Collection) (*mcpCollection, error) {
	fields, err := json.Marshal(c.Fields)
	if err != nil {
		return nil, err
	}
	return &mcpCollection{
		Id: c.Id, Name: c.Name, Type: c.Type, Fields: fields, Indexes: c.Indexes,
		mcpCollectionRules: mcpCollectionRules{c.ListRule, c.ViewRule, c.CreateRule, c.UpdateRule, c.DeleteRule},
	}, nil
}

func (r mcpRules) apply(body map[string]any) {
	for name, rule := range map[string]*string{"listRule": r.ListRule, "viewRule": r.ViewRule, "createRule": r.CreateRule, "updateRule": r.UpdateRule, "deleteRule": r.DeleteRule} {
		if rule != nil {
			body[name] = *rule
		}
	}
}

// collection returns a regular collection. The system ones have the credentials of the app.
func (a *mcpAgent) collection(nameOrId string) (*core.Collection, error) {
	collection, err := a.app.FindCachedCollectionByNameOrId(nameOrId)
	if err != nil {
		return nil, fmt.Errorf("missing collection %q", nameOrId)
	}
	if collection.System {
		return nil, errMCPSystemCollection
	}
	return collection, nil
}

// checkExpression rejects the expressions that could be used to guess the values of the system collections.
func (a *mcpAgent) checkExpression(values ...string) error {
	collections, err := a.app.FindAllCollections()
	if err != nil {
		return err
	}
	for _, collection := range collections {
		for _, value := range values {
			if collection.System && (strings.Contains(value, collection.Name) || strings.Contains(value, collection.Id)) {
				return errMCPSystemCollection
			}
		}
	}
	return nil
}

func (a *mcpAgent) can(resource string, level string) bool {
	info := &core.RequestInfo{Context: core.RequestInfoContextDefault, Auth: a.staff}
	return info.Can(a.app, resource, level)
}

func mcpPagination(page int, perPage int) url.Values {
	if perPage <= 0 {
		perPage = 30
	}
	return url.Values{"page": {strconv.Itoa(max(page, 1))}, "perPage": {strconv.Itoa(min(perPage, 200))}}
}

func recordsPath(collection *core.Collection, id string) string {
	result := "/api/collections/" + url.PathEscape(collection.Id) + "/records"
	if id != "" {
		result += "/" + url.PathEscape(id)
	}
	return result
}

func (a *mcpAgent) addDataTools(server *mcp.Server) {
	addMCPTool(a, server, "", mcpToolRead, "get_overview", "App name, url, what this token can do and the list of collections and themes.",
		func(ctx context.Context, _ struct{}) (any, error) {
			settings := a.app.Settings()
			result := map[string]any{
				"name": settings.Meta.AppName, "url": settings.Meta.AppURL, "staff": a.staff.Email(), "scopes": a.token.Scopes,
			}
			if a.token.HasScope(core.AgentScopeCollectionsRead) || a.token.HasScope(core.AgentScopeRecordsRead) {
				names, err := a.collectionNames()
				if err != nil {
					return nil, err
				}
				result["collections"] = names
			}
			if a.token.HasScope(core.AgentScopeWebsiteRead) && a.can(core.PermissionResourceWebsite, core.PermissionLevelRead) {
				themes, err := a.app.Website().Themes()
				if err != nil {
					return nil, err
				}
				result["themes"] = themes
			}
			return result, nil
		})

	addMCPTool(a, server, core.AgentScopeCollectionsRead, mcpToolRead, "list_collections", "Names, types and ids of the collections.",
		func(ctx context.Context, _ struct{}) (any, error) { return a.collectionNames() })

	schemaScope := core.AgentScopeCollectionsRead
	if a.token.HasScope(core.AgentScopeRecordsRead) {
		schemaScope = "" // it isn't possible to work with the records without knowing their fields
	}
	addMCPTool(a, server, schemaScope, mcpToolRead, "get_collection", "Fields, API rules and indexes of a collection.",
		func(ctx context.Context, in mcpCollectionInput) (any, error) {
			collection, err := a.collection(in.Collection)
			if err != nil {
				return nil, err
			}
			if !a.canSeeCollection(collection) {
				return nil, errors.New("the staff member of the token can't see this collection")
			}
			return newMCPCollection(collection)
		})

	addMCPTool(a, server, core.AgentScopeCollectionsWrite, mcpToolWrite, "create_collection", "Creates a collection. It needs the Owner role.",
		func(ctx context.Context, in mcpCreateCollectionInput) (any, error) {
			if in.Type == "" {
				in.Type = core.CollectionTypeBase
			}
			// a view could read any table
			if in.Type != core.CollectionTypeBase && in.Type != core.CollectionTypeAuth {
				return nil, errors.New("the type must be base or auth")
			}
			body := map[string]any{"name": in.Name, "type": in.Type, "fields": in.Fields, "indexes": in.Indexes}
			in.Rules.apply(body)
			if err := a.checkRules(in.Rules); err != nil {
				return nil, err
			}
			if _, err := a.call(ctx, http.MethodPost, "/api/collections", nil, body); err != nil {
				return nil, err
			}
			collection, err := a.app.FindCollectionByNameOrId(in.Name)
			if err != nil {
				return nil, err
			}
			return newMCPCollection(collection)
		})

	addMCPTool(a, server, core.AgentScopeCollectionsWrite, mcpToolDestructive, "update_collection", "Changes the fields, rules or indexes of a collection. The fields that aren't mentioned are kept. It needs the Owner role.",
		func(ctx context.Context, in mcpUpdateCollectionInput) (any, error) {
			collection, err := a.collection(in.Collection)
			if err != nil {
				return nil, err
			}
			if collection.IsView() {
				return nil, errors.New("the view collections can't be changed by the agents")
			}
			if err := a.checkRules(in.Rules); err != nil {
				return nil, err
			}

			body := map[string]any{}
			if in.Name != "" {
				body["name"] = in.Name
			}
			if in.Indexes != nil {
				body["indexes"] = in.Indexes
			}
			in.Rules.apply(body)
			for _, rule := range in.StaffOnly {
				if !slices.Contains([]string{"listRule", "viewRule", "createRule", "updateRule", "deleteRule"}, rule) {
					return nil, fmt.Errorf("unknown rule %q", rule)
				}
				body[rule] = nil
			}
			if len(in.SetFields) > 0 || len(in.RemoveFields) > 0 {
				if body["fields"], err = mcpMergeFields(collection, in.SetFields, in.RemoveFields); err != nil {
					return nil, err
				}
			}

			if _, err := a.call(ctx, http.MethodPatch, "/api/collections/"+url.PathEscape(collection.Id), nil, body); err != nil {
				return nil, err
			}
			if collection, err = a.app.FindCollectionByNameOrId(collection.Id); err != nil {
				return nil, err
			}
			return newMCPCollection(collection)
		})

	addMCPTool(a, server, core.AgentScopeRecordsRead, mcpToolRead, "list_records", "Searches the records of a collection.",
		func(ctx context.Context, in mcpListRecordsInput) (any, error) {
			collection, err := a.collection(in.Collection)
			if err != nil {
				return nil, err
			}
			if err := a.checkExpression(in.Filter, in.Sort, in.Expand); err != nil {
				return nil, err
			}
			query := mcpPagination(in.Page, in.PerPage)
			for name, value := range map[string]string{"filter": in.Filter, "sort": in.Sort, "expand": in.Expand, "fields": in.Fields} {
				if value != "" {
					query.Set(name, value)
				}
			}
			return a.call(ctx, http.MethodGet, recordsPath(collection, ""), query, nil)
		})

	addMCPTool(a, server, core.AgentScopeRecordsRead, mcpToolRead, "get_record", "Returns a single record.",
		func(ctx context.Context, in mcpRecordInput) (any, error) {
			collection, err := a.collection(in.Collection)
			if err != nil {
				return nil, err
			}
			if in.Id == "" {
				return nil, errors.New("missing record id")
			}
			return a.call(ctx, http.MethodGet, recordsPath(collection, in.Id), nil, nil)
		})

	addMCPTool(a, server, core.AgentScopeRecordsWrite, mcpToolWrite, "create_record", "Creates a record. The files can't be uploaded.",
		func(ctx context.Context, in mcpCreateRecordInput) (any, error) {
			collection, err := a.collection(in.Collection)
			if err != nil {
				return nil, err
			}
			return a.call(ctx, http.MethodPost, recordsPath(collection, ""), nil, in.Data)
		})

	addMCPTool(a, server, core.AgentScopeRecordsWrite, mcpToolDestructive, "update_record", "Changes some fields of a record.",
		func(ctx context.Context, in mcpUpdateRecordInput) (any, error) {
			collection, err := a.collection(in.Collection)
			if err != nil {
				return nil, err
			}
			if in.Id == "" {
				return nil, errors.New("missing record id")
			}
			return a.call(ctx, http.MethodPatch, recordsPath(collection, in.Id), nil, in.Data)
		})

	addMCPTool(a, server, core.AgentScopeRecordsWrite, mcpToolDestructive, "delete_record", "Deletes a record permanently.",
		func(ctx context.Context, in mcpRecordInput) (any, error) {
			collection, err := a.collection(in.Collection)
			if err != nil {
				return nil, err
			}
			if in.Id == "" {
				return nil, errors.New("missing record id")
			}
			if _, err := a.call(ctx, http.MethodDelete, recordsPath(collection, in.Id), nil, nil); err != nil {
				return nil, err
			}
			return "The record was deleted.", nil
		})

	addMCPTool(a, server, core.AgentScopeLogsRead, mcpToolRead, "list_logs", "Latest logs of the server (requests and errors).",
		func(ctx context.Context, in mcpLogsInput) (any, error) {
			query := mcpPagination(in.Page, in.PerPage)
			query.Set("sort", "-created")
			if in.Filter != "" {
				query.Set("filter", in.Filter)
			}
			return a.call(ctx, http.MethodGet, "/api/logs", query, nil)
		})
}

func (a *mcpAgent) canSeeCollection(collection *core.Collection) bool {
	if a.can(core.PermissionResourceCollections, core.PermissionLevelRead) {
		return true
	}
	info := &core.RequestInfo{Context: core.RequestInfoContextDefault, Auth: a.staff}
	perms := info.Permissions(a.app)

	return perms != nil && (perms.Owner || perms.Permissions.HasAnyCollectionAction(collection.Id))
}

func (a *mcpAgent) collectionNames() (any, error) {
	collections, err := a.app.FindAllCollections()
	if err != nil {
		return nil, err
	}
	result := []map[string]string{}
	for _, c := range collections {
		if !c.System && a.canSeeCollection(c) {
			result = append(result, map[string]string{"id": c.Id, "name": c.Name, "type": c.Type})
		}
	}
	return result, nil
}

func (a *mcpAgent) checkRules(rules mcpRules) error {
	for _, rule := range []*string{rules.ListRule, rules.ViewRule, rules.CreateRule, rules.UpdateRule, rules.DeleteRule} {
		if rule != nil {
			if err := a.checkExpression(*rule); err != nil {
				return err
			}
		}
	}
	return nil
}

// mcpMergeFields returns the complete list of fields, because the ones missing in a collection update are deleted.
func mcpMergeFields(collection *core.Collection, set []map[string]any, remove []string) ([]map[string]any, error) {
	raw, err := json.Marshal(collection.Fields)
	if err != nil {
		return nil, err
	}
	fields := []map[string]any{}
	if err := json.Unmarshal(raw, &fields); err != nil {
		return nil, err
	}
	find := func(name any) int {
		return slices.IndexFunc(fields, func(f map[string]any) bool { return f["name"] == name })
	}

	for _, name := range remove {
		i := find(name)
		if i < 0 {
			return nil, fmt.Errorf("missing field %q", name)
		}
		fields = slices.Delete(fields, i, i+1)
	}
	for _, field := range set {
		name, _ := field["name"].(string)
		if name == "" {
			return nil, errors.New("the fields must have a name")
		}
		i := find(name)
		if i < 0 {
			fields = append(fields, field)
			continue
		}
		if t, ok := field["type"]; ok && t != fields[i]["type"] {
			return nil, fmt.Errorf("the type of the field %q can't be changed", name)
		}
		for key, value := range field {
			if key != "id" {
				fields[i][key] = value
			}
		}
	}

	return fields, nil
}
