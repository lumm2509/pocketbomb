import { useLocation } from "react-router-dom"

import { RouteFocusModal } from "@/components/modals"
import { useCollections, useCollectionScaffolds } from "@/hooks/api/collections"
import { duplicateCollection } from "@/lib/collections"
import type { Collection, CollectionField } from "@/lib/js-sdk"

import { CollectionForm } from "../common/collection-form/collection-form"

export const CollectionCreate = () => {
  const { state } = useLocation()
  const { data: scaffolds, error } = useCollectionScaffolds()
  const { collections } = useCollections()

  if (error) {
    throw error
  }

  const source = state?.duplicate && collections?.find((c) => c.id === state.duplicate)
  const isReady = scaffolds && (!state?.duplicate || collections)
  const timestamps = [
    { id: "", name: "created", type: "autodate", onCreate: true, onUpdate: false, system: false, hidden: false, presentable: false },
    { id: "", name: "updated", type: "autodate", onCreate: true, onUpdate: true, system: false, hidden: false, presentable: false },
  ] as CollectionField[]

  return (
    <RouteFocusModal prev="/collections">
      {isReady && (
        <CollectionForm
          defaultValues={
            source
              ? ({ ...scaffolds[source.type as keyof typeof scaffolds], ...duplicateCollection(source) } as Collection)
              : { ...scaffolds.base, fields: [...scaffolds.base.fields, ...timestamps] }
          }
        />
      )}
    </RouteFocusModal>
  )
}
