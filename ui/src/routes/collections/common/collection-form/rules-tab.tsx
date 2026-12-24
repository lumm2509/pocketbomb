import { useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { RuleField } from "@/components/common/rule-field"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import type { Collection } from "@/lib/js-sdk"

export const RulesTab = ({ isSystem }: { isSystem?: boolean }) => {
  const { t } = useTranslation()
  const { control } = useFormContext<Collection>()
  const type = useWatch({ control, name: "type" })

  return (
    <>
      <Section>
        <SectionHeader
          title={t("API rules")}
          description={
            <>
              {t("Filters that decide who can access the records. Besides the collection fields you can use:")}{" "}
              <code>@request.auth.*</code>, <code>@request.body.*</code>, <code>@request.query.*</code>, <code>@request.headers.*</code>,{" "}
              <code>@collection.NAME.*</code>
            </>
          }
        />
        <SectionBody>
          <RuleField name="listRule" label={t("List/Search rule")} disabled={isSystem} />
          <RuleField name="viewRule" label={t("View rule")} disabled={isSystem} />
          {type !== "view" && (
            <>
              <RuleField name="createRule" label={t("Create rule")} disabled={isSystem} hint={t("The fields hold the values that are going to be inserted.")} />
              <RuleField
                name="updateRule"
                label={t("Update rule")}
                disabled={isSystem}
                hint={t("The fields hold the existing values. Use @request.body.* for the submitted ones.")}
              />
              <RuleField name="deleteRule" label={t("Delete rule")} disabled={isSystem} />
            </>
          )}
        </SectionBody>
      </Section>
      {type === "auth" && (
        <Section>
          <SectionHeader title={t("Additional auth rules")} />
          <SectionBody>
            <RuleField
              name="authRule"
              label={t("Authentication rule")}
              disabled={isSystem}
              superuserText={t("Nobody can authenticate in this collection")}
              hint={t("Executed before each authentication, e.g. verified = true to allow only verified users.")}
            />
            <RuleField
              name="manageRule"
              label={t("Manage rule")}
              disabled={isSystem}
              hint={t("Grants full management of the auth records, e.g. changing the password without the old one.")}
            />
          </SectionBody>
        </Section>
      )}
    </>
  )
}
