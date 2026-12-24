import type { TFunction } from "i18next"

import { fieldTypes, isMultiple } from "@/lib/collections"
import type { Collection, CollectionField } from "@/lib/js-sdk"

export type EndpointParam = { name: string; type: string; description?: string; required?: boolean }

export type Endpoint = {
  id: string
  group: string
  title: string
  method: string
  path: string
  description: string
  auth?: string
  params?: { title: string; items: EndpointParam[] }[]
  request: { js: string; curl: string }
  response?: string
}

const sample = (field: CollectionField, id = "RECORD_ID"): unknown => {
  const one = {
    text: field.primaryKey ? id : "text",
    editor: "<p>text</p>",
    number: 123,
    bool: true,
    email: "test@example.com",
    url: "https://example.com",
    date: "2026-01-01 10:00:00.123Z",
    autodate: "2026-01-01 10:00:00.123Z",
    select: field.values?.[0] ?? "option",
    file: "filename.jpg",
    relation: "RELATION_RECORD_ID",
    json: { key: "value" },
    geoPoint: { lon: 23.32, lat: 42.69 },
    password: "12345678",
  }[field.type]

  return isMultiple(field) ? [one] : one
}

const ruleText = (t: TFunction, rule: string | null) =>
  rule === null ? t("Superusers only") : rule === "" ? t("Public (no authentication required)") : `${t("Restricted by the rule")}: ${rule}`

/** Returns the documented endpoints of a collection. */
export const collectionEndpoints = (t: TFunction, collection: Collection, baseUrl: string): Endpoint[] => {
  const { name } = collection
  const isAuth = collection.type === "auth"
  const isView = collection.type === "view"
  const path = `/api/collections/${name}/records`
  const visible = collection.fields.filter((f) => !f.hidden && f.type !== "password")
  const writable = collection.fields.filter((f) => f.type !== "autodate" && !["tokenKey", "password", "id"].includes(f.name) && !f.hidden)
  const relations = visible.filter((f) => f.type === "relation").map((f) => f.name)

  const record = {
    collectionId: collection.id,
    collectionName: name,
    ...Object.fromEntries(visible.map((f) => [f.name, sample(f)])),
  }
  const body = {
    ...Object.fromEntries(writable.filter((f) => f.type !== "file").map((f) => [f.name, sample(f)])),
    ...(isAuth && { password: "12345678", passwordConfirm: "12345678" }),
  }
  const json = (value: unknown) => JSON.stringify(value, null, 2)

  const js = (code: string) => `import PocketBase from "pocketbase"\n\nconst pb = new PocketBase("${baseUrl}")\n\n${code}`
  const curl = (method: string, url: string, data?: unknown) =>
    [
      `curl${method === "GET" ? "" : ` -X ${method}`} "${baseUrl}${url}"`,
      `-H "Authorization: Bearer TOKEN"`,
      ...(data ? [`-H "Content-Type: application/json"`, `-d '${JSON.stringify(data)}'`] : []),
    ].join(" \\\n  ")

  const expand = { name: "expand", type: "String", description: `${t("Relations to include in the response, e.g.")} ${relations.join(",") || "relField1,relField2.subRelField"}` }
  const fields = { name: "fields", type: "String", description: t("Comma separated fields to return, e.g. *,description:excerpt(200,true)") }
  const idParam = { title: t("Path parameters"), items: [{ name: "id", type: "String", description: t("ID of the record"), required: true }] }
  const bodyParams = {
    title: t("Body parameters"),
    items: [
      ...writable.map((f) => ({
        name: f.name,
        type: fieldTypes[f.type]?.label ?? f.type,
        required: f.required,
        description: [f.help, f.type === "file" && t("Send it as multipart/form-data. Use the + and - modifiers to append or remove files."), f.values?.join(", ")]
          .filter(Boolean)
          .join(" "),
      })),
      ...(isAuth
        ? [
            { name: "password", type: "String", required: true, description: "" },
            { name: "passwordConfirm", type: "String", required: true, description: "" },
          ]
        : []),
    ],
  }

  const records = t("Records")
  const endpoints: Endpoint[] = [
    {
      id: "list",
      group: records,
      title: t("List/Search"),
      method: "GET",
      path,
      description: t("Returns a paginated list of records with filters and sorting."),
      auth: ruleText(t, collection.listRule),
      params: [
        {
          title: t("Query parameters"),
          items: [
            { name: "page", type: "Number", description: t("Page number (1 by default)") },
            { name: "perPage", type: "Number", description: t("Records per page (30 by default)") },
            { name: "sort", type: "String", description: t("Sort fields, prefix with - for a descending order, e.g. -created,id") },
            { name: "filter", type: "String", description: `${t("Filter expression, e.g.")} (id='abc' && created>'2026-01-01'). ${t("Operators")}: = != > >= < <= ~ !~ ?= ?!= ?> ?~` },
            expand,
            fields,
            { name: "skipTotal", type: "Boolean", description: t("Skips the total count to speed up the query") },
          ],
        },
      ],
      request: {
        js: js(`const result = await pb.collection("${name}").getList(1, 50, {\n  filter: 'created >= "2026-01-01 00:00:00"',\n  sort: "-created",\n})`),
        curl: curl("GET", `${path}?page=1&perPage=50`),
      },
      response: json({ page: 1, perPage: 30, totalPages: 1, totalItems: 1, items: [record] }),
    },
    {
      id: "view",
      group: records,
      title: t("View"),
      method: "GET",
      path: `${path}/:id`,
      description: t("Returns a single record."),
      auth: ruleText(t, collection.viewRule),
      params: [idParam, { title: t("Query parameters"), items: [expand, fields] }],
      request: { js: js(`const record = await pb.collection("${name}").getOne("RECORD_ID")`), curl: curl("GET", `${path}/RECORD_ID`) },
      response: json(record),
    },
  ]

  if (!isView) {
    endpoints.push(
      {
        id: "create",
        group: records,
        title: t("Create"),
        method: "POST",
        path,
        description: t("Creates a new record. The body can be sent as JSON or multipart/form-data."),
        auth: ruleText(t, collection.createRule),
        params: [bodyParams, { title: t("Query parameters"), items: [expand, fields] }],
        request: { js: js(`const data = ${json(body)}\n\nconst record = await pb.collection("${name}").create(data)`), curl: curl("POST", path, body) },
        response: json(record),
      },
      {
        id: "update",
        group: records,
        title: t("Update"),
        method: "PATCH",
        path: `${path}/:id`,
        description: isAuth
          ? t("Updates a record. Changing the password requires oldPassword and invalidates the issued tokens.")
          : t("Updates a record with the submitted fields."),
        auth: ruleText(t, collection.updateRule),
        params: [idParam, bodyParams, { title: t("Query parameters"), items: [expand, fields] }],
        request: {
          js: js(`const data = ${json(body)}\n\nconst record = await pb.collection("${name}").update("RECORD_ID", data)`),
          curl: curl("PATCH", `${path}/RECORD_ID`, body),
        },
        response: json(record),
      },
      {
        id: "delete",
        group: records,
        title: t("Delete"),
        method: "DELETE",
        path: `${path}/:id`,
        description: t("Deletes a record and the references that depend on it. Returns 204 without content."),
        auth: ruleText(t, collection.deleteRule),
        params: [idParam],
        request: { js: js(`await pb.collection("${name}").delete("RECORD_ID")`), curl: curl("DELETE", `${path}/RECORD_ID`) },
      },
      {
        id: "realtime",
        group: records,
        title: t("Realtime"),
        method: "SSE",
        path: "/api/realtime",
        description: t("Subscribes to the record changes with Server-sent events. The List rule applies to the collection topic and the View rule to a single record."),
        request: {
          js: js(
            `// all records of the collection\nawait pb.collection("${name}").subscribe("*", (e) => {\n  console.log(e.action, e.record)\n})\n\n// a single record\nawait pb.collection("${name}").subscribe("RECORD_ID", (e) => console.log(e.record))\n\nawait pb.collection("${name}").unsubscribe()`
          ),
          curl: `curl -N "${baseUrl}/api/realtime"\n\n# submit the subscriptions with the received clientId\n${curl("POST", "/api/realtime", { clientId: "CLIENT_ID", subscriptions: [`${name}/*`] })}`,
        },
        response: json({ action: "create", record }),
      },
      {
        id: "batch",
        group: records,
        title: t("Batch"),
        method: "POST",
        path: "/api/batch",
        description: t("Creates, updates, upserts and deletes multiple records in a single transaction. It must be enabled in the settings."),
        request: {
          js: js(
            `const batch = pb.createBatch()\n\nbatch.collection("${name}").create({ /* ... */ })\nbatch.collection("${name}").update("RECORD_ID", { /* ... */ })\nbatch.collection("${name}").delete("RECORD_ID")\nbatch.collection("${name}").upsert({ id: "RECORD_ID" })\n\nconst result = await batch.send()`
          ),
          curl: curl("POST", "/api/batch", {
            requests: [
              { method: "POST", url: path, body: {} },
              { method: "DELETE", url: `${path}/RECORD_ID` },
            ],
          }),
        },
        response: json([
          { status: 200, body: record },
          { status: 204, body: null },
        ]),
      }
    )
  }

  if (!isAuth) {
    return endpoints
  }

  const issuer = `/oauth2/${name}`
  const form = (url: string, lines: string[]) => [`curl -X POST "${baseUrl}${url}"`, ...lines.map((l) => `-d '${l}'`)].join(" \\\n  ")
  const post = (url: string, data: Record<string, string>) =>
    `const response = await fetch("${baseUrl}${url}", {\n  method: "POST",\n  body: new URLSearchParams(${json(data).replace(/\n/g, "\n  ")}),\n})\nconst result = await response.json()`
  const group = "OAuth2 / OIDC"
  const tokenResponse = json({ access_token: "...", token_type: "Bearer", expires_in: 3600, refresh_token: "...", id_token: "...", scope: "openid profile" })

  const credentials: Endpoint = {
    id: "client-credentials",
    group,
    title: t("Client credentials"),
    method: "POST",
    path: `${issuer}/token`,
    description: t("Exchanges the client id and secret for an access token (server to server)."),
    request: {
      js: post(`${issuer}/token`, { grant_type: "client_credentials", client_id: "CLIENT_ID", client_secret: "CLIENT_SECRET" }),
      curl: form(`${issuer}/token`, ["grant_type=client_credentials", "client_id=CLIENT_ID", "client_secret=CLIENT_SECRET"]),
    },
    response: json({ access_token: "...", token_type: "Bearer", expires_in: 3600, scope: "read_posts" }),
  }
  const revoke: Endpoint = {
    id: "revoke",
    group,
    title: t("Revoke"),
    method: "POST",
    path: `${issuer}/revoke`,
    description: t("Revokes the session of an access or refresh token."),
    request: {
      js: post(`${issuer}/revoke`, { token: "REFRESH_TOKEN", client_id: "CLIENT_ID" }),
      curl: form(`${issuer}/revoke`, ["token=REFRESH_TOKEN", "client_id=CLIENT_ID"]),
    },
  }

  // the application installations support only the client_credentials grant
  if (name === "_applicationInstallations") {
    return [...endpoints, credentials, revoke]
  }

  return [
    ...endpoints,
    {
      id: "authorize",
      group,
      title: t("Authorize"),
      method: "GET",
      path: `${issuer}/authorize`,
      description: t("Redirects the browser to the hosted login page. Use the authorization code flow with PKCE."),
      params: [
        {
          title: t("Query parameters"),
          items: [
            { name: "response_type", type: "String", description: "code", required: true },
            { name: "client_id", type: "String", required: true },
            { name: "redirect_uri", type: "String", required: true, description: t("One of the redirect URIs of the client") },
            { name: "code_challenge", type: "String", required: true, description: "BASE64URL(SHA256(code_verifier))" },
            { name: "code_challenge_method", type: "String", required: true, description: "S256" },
            { name: "scope", type: "String", description: "openid email profile offline_access" },
            { name: "state", type: "String", description: t("Random value to prevent CSRF attacks") },
            { name: "nonce", type: "String", description: t("Random value included in the id_token") },
          ],
        },
      ],
      request: {
        js: `const url = new URL("${baseUrl}${issuer}/authorize")\nurl.search = new URLSearchParams({\n  response_type: "code",\n  client_id: "CLIENT_ID",\n  redirect_uri: "https://example.com/callback",\n  code_challenge: codeChallenge,\n  code_challenge_method: "S256",\n  scope: "openid email profile offline_access",\n  state,\n})\nwindow.location.href = url`,
        curl: `${baseUrl}${issuer}/authorize?response_type=code&client_id=CLIENT_ID&redirect_uri=https%3A%2F%2Fexample.com%2Fcallback&code_challenge=CODE_CHALLENGE&code_challenge_method=S256&scope=openid+email+profile&state=STATE`,
      },
    },
    {
      id: "token",
      group,
      title: t("Token"),
      method: "POST",
      path: `${issuer}/token`,
      description: t("Exchanges the authorization code or a refresh token for new tokens. The refresh tokens are rotated on each use."),
      request: {
        js: post(`${issuer}/token`, {
          grant_type: "authorization_code",
          code: "CODE",
          redirect_uri: "https://example.com/callback",
          client_id: "CLIENT_ID",
          code_verifier: "CODE_VERIFIER",
        }),
        curl: `${form(`${issuer}/token`, ["grant_type=authorization_code", "code=CODE", "redirect_uri=https://example.com/callback", "client_id=CLIENT_ID", "code_verifier=CODE_VERIFIER"])}\n\n# refresh\n${form(`${issuer}/token`, ["grant_type=refresh_token", "refresh_token=REFRESH_TOKEN", "client_id=CLIENT_ID"])}`,
      },
      response: tokenResponse,
    },
    {
      id: "userinfo",
      group,
      title: t("User info"),
      method: "GET",
      path: `${issuer}/userinfo`,
      description: t("Returns the claims of the authenticated user (requires the openid scope)."),
      request: {
        js: `const response = await fetch("${baseUrl}${issuer}/userinfo", {\n  headers: { Authorization: \`Bearer \${accessToken}\` },\n})\nconst claims = await response.json()`,
        curl: curl("GET", `${issuer}/userinfo`),
      },
      response: json({ sub: "RECORD_ID", email: "test@example.com", email_verified: true, name: "Test" }),
    },
    revoke,
    {
      id: "logout",
      group,
      title: t("Logout"),
      method: "GET",
      path: `${issuer}/logout`,
      description: t("Redirects the browser to end the hosted login session and returns to the app."),
      params: [
        {
          title: t("Query parameters"),
          items: [
            { name: "id_token_hint", type: "String", description: t("id_token of the session") },
            { name: "client_id", type: "String" },
            { name: "post_logout_redirect_uri", type: "String", description: t("One of the logout redirect URIs of the client") },
            { name: "state", type: "String" },
          ],
        },
      ],
      request: {
        js: `const url = new URL("${baseUrl}${issuer}/logout")\nurl.search = new URLSearchParams({\n  id_token_hint: idToken,\n  post_logout_redirect_uri: "https://example.com",\n})\nwindow.location.href = url`,
        curl: `${baseUrl}${issuer}/logout?id_token_hint=ID_TOKEN&post_logout_redirect_uri=https%3A%2F%2Fexample.com`,
      },
    },
  ]
}
