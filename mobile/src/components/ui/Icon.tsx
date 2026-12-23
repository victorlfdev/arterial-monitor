import React from "react";
import { Platform } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useAppColors } from "@/theme";

type Glyphs = { ios: keyof typeof Ionicons.glyphMap; md: keyof typeof MaterialIcons.glyphMap };

/** Ionicons no iOS, Material no Android e na web. Nome fora desta lista não compila. */
const icons = {
  add: { ios: "add", md: "add" },
  camera: { ios: "camera", md: "photo-camera" },
  photo: { ios: "image", md: "photo-library" },
  share: { ios: "share-outline", md: "share" },
  document: { ios: "document-text", md: "description" },
  print: { ios: "print", md: "print" },
  download: { ios: "download", md: "download" },
  clock: { ios: "time", md: "schedule" },
  sun: { ios: "sunny", md: "wb-sunny" },
  moon: { ios: "moon", md: "nightlight-round" },
  calendar: { ios: "calendar", md: "calendar-today" },
  pill: { ios: "medkit", md: "medication" },
  medkit: { ios: "medkit", md: "medical-services" },
  heart: { ios: "heart", md: "favorite" },
  hand: { ios: "hand-left", md: "back-hand" },
  symptom: { ios: "body", md: "sick" },
  notes: { ios: "create", md: "notes" },
  alert: { ios: "alert-circle", md: "error" },
  warning: { ios: "warning", md: "warning" },
  info: { ios: "information-circle", md: "info" },
  help: { ios: "help-circle", md: "help" },
  phone: { ios: "call", md: "phone" },
  check: { ios: "checkmark", md: "check" },
  "check-circle": { ios: "checkmark-circle", md: "check-circle" },
  trophy: { ios: "trophy", md: "emoji-events" },
  medal: { ios: "medal", md: "military-tech" },
  flame: { ios: "flame", md: "local-fire-department" },
  star: { ios: "star", md: "star" },
  flag: { ios: "flag", md: "flag" },
  lock: { ios: "lock-closed", md: "lock" },
  pause: { ios: "pause", md: "pause" },
  play: { ios: "play", md: "play-arrow" },
  edit: { ios: "pencil", md: "edit" },
  trash: { ios: "trash", md: "delete" },
  close: { ios: "close", md: "close" },
  search: { ios: "search", md: "search" },
  back: { ios: "chevron-back", md: "arrow-back" },
  forward: { ios: "chevron-forward", md: "chevron-right" },
  "chevron-down": { ios: "chevron-down", md: "expand-more" },
  "chevron-up": { ios: "chevron-up", md: "expand-less" },
  "arrow-up": { ios: "arrow-up", md: "arrow-upward" },
  sync: { ios: "sync", md: "sync" },
  "cloud-off": { ios: "cloud-offline", md: "cloud-off" },
  "cloud-done": { ios: "cloud-done", md: "cloud-done" },
  settings: { ios: "settings", md: "settings" },
  server: { ios: "server", md: "dns" },
  user: { ios: "person", md: "person" },
  bell: { ios: "notifications", md: "notifications" },
  chart: { ios: "trending-up", md: "trending-up" },
  home: { ios: "home", md: "home" },
} as const satisfies Record<string, Glyphs>;

export type IconName = keyof typeof icons;
export const iconNames = Object.keys(icons) as IconName[];

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

/** Sempre decorativo: o rótulo acessível fica no controle que o contém. */
export function Icon({ name, size = 24, color }: IconProps) {
  const colors = useAppColors();
  const shared = {
    size,
    color: color ?? colors.label,
    // O desenho acompanha a caixa que o contém; quem amplia é o texto ao lado.
    allowFontScaling: false,
    accessible: false,
    accessibilityElementsHidden: true,
    importantForAccessibility: "no" as const,
    "aria-hidden": true,
  };
  return Platform.OS === "ios" ? (
    <Ionicons name={icons[name].ios} {...shared} />
  ) : (
    <MaterialIcons name={icons[name].md} {...shared} />
  );
}
