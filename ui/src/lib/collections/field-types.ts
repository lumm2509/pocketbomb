import {
  AtSign,
  Braces,
  Calendar,
  CalendarCheck,
  FileImage,
  Hash,
  KeyRound,
  Link,
  List,
  type LucideIcon,
  MapPin,
  PencilLine,
  ToggleLeft,
  Type,
  Workflow,
} from "lucide-react"

import type { FieldType } from "@/lib/js-sdk"

type FieldTypeInfo = { icon: LucideIcon; label: string; defaults?: Record<string, unknown>; system?: boolean }

export const fieldTypes: Record<FieldType, FieldTypeInfo> = {
  text: { icon: Type, label: "Plain text" },
  editor: { icon: PencilLine, label: "Rich editor" },
  number: { icon: Hash, label: "Number" },
  bool: { icon: ToggleLeft, label: "Bool" },
  email: { icon: AtSign, label: "Email" },
  url: { icon: Link, label: "URL" },
  date: { icon: Calendar, label: "Datetime" },
  autodate: { icon: CalendarCheck, label: "Autodate", defaults: { onCreate: true, onUpdate: false } },
  select: { icon: List, label: "Select", defaults: { values: [], maxSelect: 1 } },
  file: { icon: FileImage, label: "File", defaults: { maxSelect: 1, mimeTypes: [], thumbs: [] } },
  relation: { icon: Workflow, label: "Relation", defaults: { collectionId: "", maxSelect: 1, cascadeDelete: false } },
  json: { icon: Braces, label: "JSON" },
  geoPoint: { icon: MapPin, label: "Geo Point" },
  password: { icon: KeyRound, label: "Password", system: true },
}
