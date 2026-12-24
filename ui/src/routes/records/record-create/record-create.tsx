import { useTranslation } from "react-i18next"
import { useLocation, useNavigate, useParams } from "react-router-dom"

import { RouteDrawer, useRouteModal } from "@/components/modals"
import { useCollection } from "@/hooks/api/collections"
import type { Collection } from "@/lib/js-sdk"

import { RecordForm } from "../common/record-form/record-form"

export const RecordCreate = () => {
  const { t } = useTranslation()
  const { collection: name } = useParams()
  const { collection } = useCollection(name)

  return (
    <RouteDrawer className="max-w-2xl">
      <RouteDrawer.Header title={t("New {{name}} record", { name })} />
      {collection && <CreateForm collection={collection} />}
    </RouteDrawer>
  )
}

const CreateForm = ({ collection }: { collection: Collection }) => {
  const { handleSuccess } = useRouteModal()
  const navigate = useNavigate()
  const { state, search } = useLocation()

  return (
    <RecordForm
      collection={collection}
      defaultValues={state?.values}
      onSaved={(record, close) =>
        close
          ? handleSuccess()
          : navigate(`/collections/${collection.name}/${record.id}/edit${search}`, { replace: true, state: { isSubmitSuccessful: true } })
      }
    />
  )
}
