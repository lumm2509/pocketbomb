import { Upload } from "lucide-react"
import { useRef, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { ChipsField, CodeField, TextareaField, TextField } from "@/components/common/form"
import { RouteDrawer, RouteModalForm, useRouteModal } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useApplicationMutation, useApplications } from "@/hooks/api/applications"
import { useCollections } from "@/hooks/api/collections"
import { sdk } from "@/lib/client"
import { handleFormError } from "@/lib/form-helpers"

type Values = {
  name: string
  handle: string
  description: string
  applicationURL: string
  developerName: string
  developerURL: string
  scopes: string[]
  manifest: string
}

const EXAMPLE = `handle = "my-app"
name = "My app"
version = "1.0.0"
application_url = "https://app.example.com"

[developer]
name = "Example"
url = "https://example.com"

[access]
scopes = ["read_posts", "write_posts"]

[[extensions]]
type = "dashboard.navigation"
handle = "home"
label = "My app"
path = "/dashboard"
`

export const ApplicationCreate = () => {
  const { t } = useTranslation()

  return (
    <RouteDrawer className="max-w-2xl">
      <RouteDrawer.Header title={t("Create app")} description={t("The permissions are granted when the app is installed.")} />
      <CreateForm />
    </RouteDrawer>
  )
}

const CreateForm = () => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { collections } = useCollections()
  const { data } = useApplications()
  const [tab, setTab] = useState("form")
  const file = useRef<HTMLInputElement>(null)

  const form = useForm<Values>({
    defaultValues: { name: "", handle: "", description: "", applicationURL: "", developerName: "", developerURL: "", scopes: [], manifest: EXAMPLE },
  })
  const { mutate, isPending } = useApplicationMutation(({ manifest, ...values }: Values) =>
    tab === "form"
      ? sdk.admin.applications.create(values)
      : sdk.admin.applications.importManifest(manifest, manifest.trim().startsWith("{") ? "json" : "toml")
  )

  const scopes = [
    ...(collections ?? []).filter((c) => !c.system).flatMap((c) => [`read_${c.name}`, `write_${c.name}`]),
    ...(data?.resources ?? [])
      .filter((r) => r.applicationGrantable)
      .flatMap((r) => r.levels.filter((l) => !r.ownerOnlyLevels.includes(l)).map((l) => `system:${l}_${r.name}`)),
  ]

  const onSubmit = form.handleSubmit((values) =>
    mutate(values, {
      onSuccess: ({ application, unchanged }) => {
        toast.success(unchanged ? t("The app already has this version") : t("App saved"))
        handleSuccess(`/applications/${application.handle}`)
      },
      onError: (error) => handleFormError(form, error),
    })
  )

  return (
    <RouteModalForm form={form}>
      <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <RouteDrawer.Body>
          <Tabs value={tab} onValueChange={setTab} className="gap-4">
            <TabsList>
              <TabsTrigger value="form">{t("Form")}</TabsTrigger>
              <TabsTrigger value="manifest">{t("Import manifest")}</TabsTrigger>
            </TabsList>
            <TabsContent value="form" className="space-y-4">
              <TextField
                name="name"
                label={t("Name")}
                required={tab === "form"}
                onBlur={(e) => {
                  if (!form.getValues("handle")) {
                    const handle = e.target.value.trim().toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
                    form.setValue("handle", handle, { shouldDirty: true })
                  }
                }}
              />
              <TextField name="handle" label={t("Handle")} required={tab === "form"} hint={t("Lowercase letters, digits and dashes. It can't be changed later.")} />
              <TextareaField name="description" label={t("Description")} optional rows={2} />
              <TextField name="applicationURL" type="url" label={t("App URL")} optional placeholder="https://app.example.com" />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField name="developerName" label={t("Developer")} optional />
                <TextField name="developerURL" type="url" label={t("Developer website")} optional />
              </div>
              <ChipsField name="scopes" label={t("Requested scopes")} optional suggestions={scopes} placeholder="read_posts" />
            </TabsContent>
            <TabsContent value="manifest" className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-muted-foreground">
                  {t("TOML or JSON. The manifest of an existing app adds a new version. It can also define webhooks, a proxy and dashboard extensions.")}
                </p>
                <Button type="button" variant="outline" size="sm" onClick={() => file.current?.click()}>
                  <Upload /> {t("Load file")}
                </Button>
                <input
                  ref={file}
                  hidden
                  type="file"
                  accept=".toml,.json"
                  onChange={async (e) => {
                    const content = await e.target.files?.[0]?.text()
                    if (content !== undefined) {
                      form.setValue("manifest", content, { shouldDirty: true })
                    }
                    e.target.value = ""
                  }}
                />
              </div>
              <CodeField name="manifest" minHeight="360px" />
            </TabsContent>
          </Tabs>
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <RouteDrawer.Close asChild>
            <Button type="button" variant="outline">
              {t("Cancel")}
            </Button>
          </RouteDrawer.Close>
          <Button type="submit" isLoading={isPending}>
            {tab === "form" ? t("Create") : t("Import")}
          </Button>
        </RouteDrawer.Footer>
      </form>
    </RouteModalForm>
  )
}
