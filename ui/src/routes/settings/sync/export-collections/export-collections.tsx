import { Download, Upload } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { JsonView } from "@/components/common/json-view-section"
import { Section } from "@/components/common/section"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { useCollections } from "@/hooks/api/collections"
import { downloadFile } from "@/lib/download"

import { cleanCollection } from "../common/schema"

export const ExportCollections = () => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const [excluded, setExcluded] = useState<string[]>([])

  const selected = (collections ?? []).filter((c) => !excluded.includes(c.id))
  const schema = JSON.stringify(selected.map(cleanCollection), null, 2)

  return (
    <SingleColumnPage
      title={t("Export collections")}
      icon={Upload}
      actions={
        <Button disabled={!selected.length} onClick={() => downloadFile(schema, "pb_schema.json")}>
          <Download /> {t("Download JSON")}
        </Button>
      }
    >
      <p className="text-muted-foreground">{t("Configuration of the collections (without their records) that can be imported in another environment.")}</p>
      <Section className="grid md:grid-cols-[240px_minmax(0,1fr)]">
        <div className="max-h-[70vh] space-y-0.5 overflow-y-auto border-r p-3">
          <Label className="flex h-8 items-center gap-2 border-b px-1 font-medium">
            <Checkbox
              checked={!excluded.length ? true : selected.length ? "indeterminate" : false}
              onCheckedChange={() => setExcluded(excluded.length ? [] : (collections ?? []).map((c) => c.id))}
            />
            {t("Select all")}
          </Label>
          {collections?.map((c) => (
            <Label key={c.id} className="flex h-7 items-center gap-2 px-1 font-normal">
              <Checkbox
                checked={!excluded.includes(c.id)}
                onCheckedChange={(v) => setExcluded(v ? excluded.filter((id) => id !== c.id) : [...excluded, c.id])}
              />
              <span className="truncate">{c.name}</span>
            </Label>
          ))}
        </div>
        <div className="p-3">
          <JsonView data={schema} maxHeight="70vh" />
        </div>
      </Section>
    </SingleColumnPage>
  )
}
