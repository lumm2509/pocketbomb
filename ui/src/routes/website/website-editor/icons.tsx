import {
  AlignLeft, Box, ChevronsDownUp, Columns3, GalleryHorizontal, Group, Heading, Image, Link2, type LucideIcon, Megaphone, Minus, MousePointerClick,
  MoveVertical, PanelBottom, PanelTop, Repeat, Rows3, Star, Tag, TextCursorInput, Type, Video, WholeWord,
} from "lucide-react"

const icons: Record<string, LucideIcon> = {
  accordion: ChevronsDownUp, button: MousePointerClick, columns: Columns3, divider: Minus, footer: PanelBottom, form: TextCursorInput, group: Group,
  header: PanelTop, heading: Heading, image: Image, link: Link2, marquee: WholeWord, megaphone: Megaphone, price: Tag, repeat: Repeat, section: Rows3,
  slideshow: GalleryHorizontal, spacer: MoveVertical, star: Star, text: AlignLeft, type: Type, video: Video,
}

export const NodeIcon = ({ name, className }: { name?: string; className?: string }) => {
  const Icon = icons[name ?? ""] ?? Box
  return <Icon className={className} aria-hidden />
}
