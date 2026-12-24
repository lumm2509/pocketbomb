import { useMutation, useQuery } from "@tanstack/react-query"
import { Clock, Play } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Section } from "@/components/common/section"
import { DataTable } from "@/components/data-table"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { sdk } from "@/lib/client"
import { toastError } from "@/lib/form-helpers"
import { usePermissions } from "@/providers/permissions-provider"

export const Crons = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { data, isPending, error } = useQuery({ queryKey: ["crons"], queryFn: () => sdk.admin.crons.list() })
  const run = useMutation({
    mutationFn: (id: string) => sdk.admin.crons.run(id),
    onSuccess: (_, id) => toast.success(t("{{id}} started", { id })),
    onError: toastError,
  })

  return (
    <SingleColumnPage narrow title={t("Crons")} icon={Clock}>
      <Section>
        <DataTable
          data={data}
          isLoading={isPending}
          error={error}
          getRowId={(c) => c.id}
          columns={[
            { id: "id", header: "Id", cell: ({ row }) => <code className="text-xs">{row.original.id}</code> },
            { id: "expression", header: t("Expression"), cell: ({ row }) => <code className="text-muted-foreground text-xs">{row.original.expression}</code> },
            {
              id: "run",
              header: "",
              cell: ({ row: { original } }) =>
                permissions.can("crons", "write") && (
                  <div className="text-right">
                    <Button variant="outline" size="sm" isLoading={run.isPending && run.variables === original.id} onClick={() => run.mutate(original.id)}>
                      <Play /> {t("Run")}
                    </Button>
                  </div>
                ),
            },
          ]}
        />
      </Section>
      <p className="text-muted-foreground">{t("The app crons can be registered only from Go or JavaScript hooks. The expressions are in UTC.")}</p>
    </SingleColumnPage>
  )
}
