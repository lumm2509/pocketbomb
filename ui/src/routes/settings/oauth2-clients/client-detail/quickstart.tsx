import { useTranslation } from "react-i18next"

import { JsonView } from "@/components/common/json-view-section"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useCollections } from "@/hooks/api/collections"
import { useSettings } from "@/hooks/api/settings"
import type { RecordModel } from "@/lib/js-sdk"
import { discoveryURL, issuerURL } from "@/lib/oauth2"

/** Integration examples of a client. */
export const Quickstart = ({ client }: { client: RecordModel }) => {
  const { t } = useTranslation()
  const { settings } = useSettings()
  const { collections } = useCollections()
  const collection = collections?.find((c) => c.id === client.collectionRef)?.name ?? ""

  const issuer = issuerURL(settings, collection)
  const redirectURI = client.redirectURIs?.[0] || "https://example.com/auth/callback"
  const scope = (client.scopes?.length ? client.scopes : ["openid", "email", "profile"]).join(" ")
  const isConfidential = client.type === "confidential"

  const snippets = {
    "Node.js": `import * as client from "openid-client"

// ${discoveryURL(settings, collection)}
const config = await client.discovery(
  new URL("${issuer}"),
  "${client.clientId}",${isConfidential ? "\n  process.env.OAUTH2_CLIENT_SECRET," : ""}
)

// 1. redirect the user to the login page
const codeVerifier = client.randomPKCECodeVerifier()
const state = client.randomState()
const nonce = client.randomNonce()
const url = client.buildAuthorizationUrl(config, {
  redirect_uri: "${redirectURI}",
  scope: "${scope}",
  code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
  code_challenge_method: "S256",
  state,
  nonce,
})

// 2. exchange the code in the redirect_uri handler
const tokens = await client.authorizationCodeGrant(config, currentURL, {
  pkceCodeVerifier: codeVerifier,
  expectedState: state,
  expectedNonce: nonce,
})`,
    env: `OAUTH2_ISSUER="${issuer}"
OAUTH2_CLIENT_ID="${client.clientId}"${isConfidential ? '\nOAUTH2_CLIENT_SECRET="..."' : ""}
OAUTH2_REDIRECT_URI="${redirectURI}"
OAUTH2_SCOPE="${scope}"`,
    cURL: `curl -X POST "${issuer}/token" \\
  ${isConfidential ? `-u "${client.clientId}:$OAUTH2_CLIENT_SECRET"` : `-d "client_id=${client.clientId}"`} \\
  -d "grant_type=authorization_code" \\
  -d "code=$CODE" \\
  -d "redirect_uri=${redirectURI}" \\
  -d "code_verifier=$CODE_VERIFIER"`,
  }

  return (
    <Section>
      <SectionHeader title={t("Quickstart")} description={t("The access tokens work with the rest of the API, limited by the granted scopes.")} />
      <SectionBody>
        <Tabs defaultValue="Node.js">
          <TabsList>
            {Object.keys(snippets).map((name) => (
              <TabsTrigger key={name} value={name}>
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
          {Object.entries(snippets).map(([name, code]) => (
            <TabsContent key={name} value={name}>
              <JsonView data={code} maxHeight="none" />
            </TabsContent>
          ))}
        </Tabs>
      </SectionBody>
    </Section>
  )
}
