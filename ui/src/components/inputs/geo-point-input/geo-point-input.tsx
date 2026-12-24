import { useMutation } from "@tanstack/react-query"
import { MapPin, Search } from "lucide-react"
import { lazy, Suspense, useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { toastError } from "@/lib/form-helpers"

export type GeoPoint = { lat: number; lon: number }

const GeoPointMap = lazy(() => import("./map"))

type GeoPointInputProps = { value?: GeoPoint | null; onChange: (value: GeoPoint) => void; id?: string; "aria-invalid"?: boolean }

export const GeoPointInput = ({ value, onChange, id, ...props }: GeoPointInputProps) => {
  const { t } = useTranslation()
  const [isMapOpen, setIsMapOpen] = useState(false)
  const [term, setTerm] = useState("")
  const point = { lat: value?.lat ?? 0, lon: value?.lon ?? 0 }

  const search = useMutation({
    mutationFn: async (q: string) => {
      const response = await fetch(`https://nominatim.openstreetmap.org/search.php?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`)
      if (!response.ok) {
        throw new Error(t("The address search failed."))
      }
      return (await response.json()) as { place_id: number; display_name: string; lat: string; lon: string }[]
    },
    onError: toastError,
  })
  const submit = () => term.trim() && search.mutate(term)

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        {(["lat", "lon"] as const).map((key) => (
          <label key={key} className="flex flex-1 items-center gap-2">
            <span className="text-muted-foreground text-xs">{key === "lat" ? "Lat" : "Lon"}</span>
            <Input
              {...props}
              id={key === "lat" ? id : undefined}
              type="number"
              step="any"
              min={key === "lat" ? -90 : -180}
              max={key === "lat" ? 90 : 180}
              value={point[key]}
              onChange={(e) => onChange({ ...point, [key]: Number(e.target.value) })}
            />
          </label>
        ))}
        <Button type="button" variant="outline" size="icon" aria-label={t("Toggle map")} aria-pressed={isMapOpen} onClick={() => setIsMapOpen(!isMapOpen)}>
          <MapPin />
        </Button>
      </div>
      {isMapOpen && (
        <>
          <div className="flex gap-2">
            <Input
              placeholder={t("Search address")}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  submit()
                }
              }}
            />
            <Button type="button" variant="outline" size="icon" aria-label={t("Search")} isLoading={search.isPending} onClick={submit}>
              {!search.isPending && <Search />}
            </Button>
          </div>
          {search.data && (
            <ul className="rounded-lg border p-1">
              {search.data.map((place) => (
                <li key={place.place_id}>
                  <button
                    type="button"
                    className="hover:bg-muted w-full truncate rounded px-2 py-1 text-left"
                    onClick={() => {
                      onChange({ lat: Number(place.lat), lon: Number(place.lon) })
                      search.reset()
                    }}
                  >
                    {place.display_name}
                  </button>
                </li>
              ))}
              {!search.data.length && <li className="text-muted-foreground px-2 py-1">{t("No results")}</li>}
            </ul>
          )}
          <Suspense fallback={<Skeleton className="h-56" />}>
            <GeoPointMap value={point} onChange={onChange} />
          </Suspense>
        </>
      )}
    </div>
  )
}
