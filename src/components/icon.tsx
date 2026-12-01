import {
  ArrowUp,
  Bookmark,
  Bug,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  CircleChevronDown,
  CircleDot,
  CircleSlash,
  Clock,
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  FileText,
  House,
  Image,
  Layers,
  Link,
  List,
  type LucideProps,
  Menu,
  Monitor,
  Moon,
  Pencil,
  Pin,
  Plus,
  QrCode,
  Replace,
  Search,
  Settings,
  SquareCheck,
  Sun,
  Table,
  Text,
  Type,
  X,
  Zap,
} from "lucide-react";

export type IconName =
  | "arrow-up"
  | "bookmark"
  | "bug"
  | "calendar"
  | "check"
  | "chevron-down"
  | "chevron-right"
  | "circle-chevron-down"
  | "circle-dot"
  | "circle-slash"
  | "clock"
  | "close"
  | "copy"
  | "ellipsis"
  | "eye"
  | "eye-off"
  | "file-text"
  | "home"
  | "image"
  | "layers"
  | "link"
  | "list"
  | "menu"
  | "monitor"
  | "moon"
  | "pin"
  | "pencil"
  | "plus"
  | "qr-code"
  | "replace"
  | "search"
  | "settings"
  | "square-check"
  | "sun"
  | "table"
  | "text"
  | "type"
  | "zap";

const icons: Record<IconName, React.ComponentType<LucideProps>> = {
  "arrow-up": ArrowUp,
  bookmark: Bookmark,
  bug: Bug,
  calendar: Calendar,
  check: Check,
  "chevron-down": ChevronDown,
  "chevron-right": ChevronRight,
  "circle-chevron-down": CircleChevronDown,
  "circle-dot": CircleDot,
  "circle-slash": CircleSlash,
  clock: Clock,
  close: X,
  copy: Copy,
  ellipsis: Ellipsis,
  eye: Eye,
  "eye-off": EyeOff,
  "file-text": FileText,
  home: House,
  image: Image,
  layers: Layers,
  link: Link,
  list: List,
  menu: Menu,
  monitor: Monitor,
  moon: Moon,
  pencil: Pencil,
  pin: Pin,
  plus: Plus,
  "qr-code": QrCode,
  replace: Replace,
  search: Search,
  settings: Settings,
  "square-check": SquareCheck,
  sun: Sun,
  table: Table,
  text: Text,
  type: Type,
  zap: Zap,
};

export type IconProps = LucideProps & {
  name: IconName;
};

export function Icon({ name, ...props }: IconProps): React.JSX.Element {
  const Component = icons[name];
  return <Component {...props} />;
}
