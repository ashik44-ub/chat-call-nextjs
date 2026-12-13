"use client";

import { useEffect, useRef } from "react";
import type * as Leaflet from "leaflet";

export interface MapPerson {
  id: string;
  name: string;
  age: number;
  city: string;
  photo: string;
  online: boolean;
  lat: number | null;
  lng: number | null;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
}

/** Distance in km between two lat/lng points. */
export function distanceKm(
  aLat: number, aLng: number, bLat: number, bLng: number
): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) *
      Math.cos((bLat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function fmtDistance(km: number): string {
  if (km < 1) return "less than 1 km away";
  if (km < 10) return `${km.toFixed(1)} km away`;
  return `${Math.round(km)} km away`;
}

/**
 * Snapchat-style map: people who shared their location appear as photo
 * markers. Tap a marker to see who they are and like them.
 * Locations are approximate (~1 km), never exact.
 */
export default function MapView({
  people,
  myLat,
  myLng,
  onLike,
}: {
  people: MapPerson[];
  myLat: number | null;
  myLng: number | null;
  onLike: (person: MapPerson) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const markersRef = useRef<Leaflet.LayerGroup | null>(null);
  const onLikeRef = useRef(onLike);
  onLikeRef.current = onLike;
  const peopleRef = useRef(people);
  peopleRef.current = people;

  // init map once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !containerRef.current || mapRef.current) return;
      const center: [number, number] =
        myLat !== null && myLng !== null ? [myLat, myLng] : [23.8103, 90.4125]; // Dhaka
      const map = L.map(containerRef.current, { zoomControl: true }).setView(
        center,
        myLat !== null ? 12 : 7
      );
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 18,
      }).addTo(map);
      markersRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      renderMarkers(L);
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markersRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function renderMarkers(L: typeof Leaflet) {
    const group = markersRef.current;
    if (!group) return;
    group.clearLayers();

    if (myLat !== null && myLng !== null) {
      const meIcon = L.divIcon({
        className: "map-marker-wrap",
        html: `<div class="map-marker me"><span>You</span></div>`,
        iconSize: [52, 52],
        iconAnchor: [26, 26],
      });
      L.marker([myLat, myLng], { icon: meIcon }).addTo(group);
    }

    for (const person of peopleRef.current) {
      if (person.lat === null || person.lng === null) continue;
      const dist =
        myLat !== null && myLng !== null
          ? fmtDistance(distanceKm(myLat, myLng, person.lat, person.lng))
          : "";
      const icon = L.divIcon({
        className: "map-marker-wrap",
        html: `<div class="map-marker ${person.online ? "online" : ""}">${
          person.photo
            ? `<img src="${person.photo}" alt="" />`
            : `<span>${initials(person.name)}</span>`
        }</div>`,
        iconSize: [52, 52],
        iconAnchor: [26, 26],
      });
      const marker = L.marker([person.lat, person.lng], { icon }).addTo(group);
      marker.bindPopup(
        `<div class="map-popup">
           <strong>${person.name}${person.age ? `, ${person.age}` : ""}</strong>
           ${person.city ? `<div>📍 ${person.city}</div>` : ""}
           ${dist ? `<div>${dist}</div>` : ""}
           ${person.online ? `<div class="map-online">● Online now</div>` : ""}
           <button class="map-like-btn" data-like="${person.id}">❤️ Like</button>
         </div>`
      );
      marker.on("popupopen", () => {
        const btn = document.querySelector<HTMLButtonElement>(
          `.map-like-btn[data-like="${person.id}"]`
        );
        if (btn) {
          btn.onclick = () => {
            onLikeRef.current(person);
            mapRef.current?.closePopup();
          };
        }
      });
    }
  }

  // re-render markers when people / my location change
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (!cancelled && mapRef.current) renderMarkers(L);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, myLat, myLng]);

  const onMap = people.filter((p) => p.lat !== null && p.lng !== null).length;

  return (
    <div className="map-wrap">
      <div ref={containerRef} className="map-container" />
      <div className="map-note">
        {onMap === 0
          ? "Nobody on the map yet — people appear here when they share their location 📍"
          : `${onMap} ${onMap === 1 ? "person" : "people"} on the map · locations are approximate`}
      </div>
    </div>
  );
}
