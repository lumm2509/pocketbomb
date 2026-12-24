import { Dices } from "lucide-react"
import { useState } from "react"
import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { SwitchField, TextField } from "@/components/common/form"
import { Button } from "@/components/ui/button"
import { randomId, SUPERUSERS } from "@/lib/collections"
import type { Collection } from "@/lib/js-sdk"

/** Email and password of an auth record. */
export const AuthFields = ({ collection, isNew }: { collection: Collection; isNew: boolean }) => {
  const { t } = useTranslation()
  const { setValue } = useFormContext()
  const [isChanging, setIsChanging] = useState(isNew)
  const email = collection.fields.find((f) => f.name === "email")

  const generate = async () => {
    const password = randomId(20)
    setValue("password", password, { shouldDirty: true })
    setValue("passwordConfirm", password, { shouldDirty: true })
    await navigator.clipboard.writeText(password)
    toast.info(t("The generated password was copied to the clipboard."))
  }

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <TextField name="email" type="email" label="email" optional={!email?.required} autoComplete="off" />
      {isChanging ? (
        <div className="space-y-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name="password" type="password" label={t("Password")} autoComplete="new-password" />
            <TextField name="passwordConfirm" type="password" label={t("Confirm password")} autoComplete="new-password" />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={generate}>
            <Dices /> {t("Generate password")}
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" onClick={() => setIsChanging(true)}>
          {t("Change password")}
        </Button>
      )}
      {collection.name !== SUPERUSERS && (
        <>
          <SwitchField name="verified" label={t("Verified")} />
          <SwitchField name="emailVisibility" label={t("Public email")} hint={t("Whether the email is visible for the other users.")} />
        </>
      )}
    </div>
  )
}
