import "leaflet/dist/leaflet.css"

import L from "leaflet"
import { useEffect, useRef } from "react"

import type { GeoPoint } from "./geo-point-input"

/** OpenStreetMap map with a draggable marker. */
const GeoPointMap = ({ value, onChange }: { value: GeoPoint; onChange: (value: GeoPoint) => void }) => {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map>(null)
  const marker = useRef<L.Marker>(null)
  const change = useRef(onChange)
  change.current = onChange

  useEffect(() => {
    const round = (n: number) => Math.round(n * 1e6) / 1e6
    const emit = ({ lat, lng }: L.LatLng) => change.current({ lat: round(lat), lon: round(L.Util.wrapNum(lng, [-180, 180])) })

    const instance = L.map(container.current!).setView([value.lat, value.lon], value.lat || value.lon ? 12 : 2)
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      referrerPolicy: "strict-origin-when-cross-origin",
    }).addTo(instance)

    const icon = L.divIcon({
      className: "",
      html: '<div style="width:16px;height:16px;border-radius:50%;background:var(--chart-1);border:3px solid #fff;box-shadow:0 1px 4px #0008"></div>',
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    })
    marker.current = L.marker([value.lat, value.lon], { draggable: true, icon }).addTo(instance)
    marker.current.on("dragend", () => emit(marker.current!.getLatLng()))
    instance.on("click", (e) => emit(e.latlng))
    map.current = instance

    return () => {
      instance.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    marker.current?.setLatLng([value.lat, value.lon])
    if (map.current && !map.current.getBounds().contains([value.lat, value.lon])) {
      map.current.panTo([value.lat, value.lon])
    }
  }, [value.lat, value.lon])

  return <div ref={container} className="isolate h-56 rounded-lg border" />
}

export default GeoPointMap
