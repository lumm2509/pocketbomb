import type { Collection, Settings } from "@/lib/js-sdk"

type Rule = Settings["rateLimits"]["rules"][number]

const AUTH_TAGS = [
  "auth",
  "requestVerification",
  "requestEmailChange",
  "oauth2Authorize",
  "oauth2Login",
  "oauth2LoginPassword",
  "oauth2LoginOTP",
  "oauth2LoginOTPVerify",
  "oauth2LoginOAuth2",
  "oauth2Signup",
  "oauth2Consent",
  "oauth2PasswordReset",
  "oauth2PasswordResetConfirm",
  "oauth2VerifyEmail",
  "oauth2VerifyEmailRequest",
  "oauth2EmailChangeConfirm",
  "oauth2Token",
]

/** Suggested labels of the rate limit rules. */
export const rateLimitTags = (collections: Collection[] = []) => {
  const tags = (collection: Pick<Collection, "name" | "type" | "fields">) =>
    [
      "list",
      "view",
      ...(collection.type === "view" ? [] : ["create", "update", "delete"]),
      ...(collection.type === "auth" ? AUTH_TAGS : []),
      ...(collection.fields.some((f) => f.type === "file") ? ["file"] : []),
    ].map((tag) => `${collection.name}:${tag}`)

  return [
    ...["list", "view", "create", "update", "delete", "file", ...AUTH_TAGS].map((tag) => `*:${tag}`),
    ...["/api/", "/api/batch", "/api/analytics/", "/api/graphql", "/oauth2/"],
    ...collections.filter((c) => !c.system).flatMap(tags),
  ]
}

const priority = ({ label }: Rule) => {
  if (label.includes(":") || !label.includes("/")) {
    return 1000 + (label.startsWith("*") ? 5 : 10)
  }
  return (label.includes(" /") ? 10 : 0) + (label.endsWith("/") ? 0 : 5)
}

/** Sorts the rules from the most to the least specific one. */
export const sortRules = (rules: Rule[]) =>
  [...rules].sort((a, b) => priority(b) - priority(a) || (a.label.endsWith("/") && b.label.endsWith("/") ? b.label.length - a.label.length : 0))
