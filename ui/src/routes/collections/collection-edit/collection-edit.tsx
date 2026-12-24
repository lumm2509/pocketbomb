import { useState } from "react"
import { useParams } from "react-router-dom"

import { RouteFocusModal } from "@/components/modals"
import { useCollection } from "@/hooks/api/collections"

import { CollectionForm } from "../common/collection-form/collection-form"

export const CollectionEdit = () => {
  const { collection: name } = useParams()
  const { collection } = useCollection(name)
  // keep the initial version while the list is refreshed after renaming it
  const [initial] = useState(collection)
  const current = initial ?? collection

  return <RouteFocusModal prev={`/collections/${name}`}>{current && <CollectionForm collection={current} defaultValues={structuredClone(current)} />}</RouteFocusModal>
}
