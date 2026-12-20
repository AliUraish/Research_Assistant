import type { SVGProps } from 'react';
import { SidebarSimple, type IconProps } from '@phosphor-icons/react';

/** Every icon in the app comes through this file, so the set can be changed in one place. */
export type { Icon } from '@phosphor-icons/react';
export {
  ArrowCounterClockwise as RotateCcw,
  ArrowDownRight,
  ArrowElbowDownLeft as CornerDownLeft,
  ArrowRight,
  ArrowsOutLineHorizontal as FitWidth,
  ArrowUp,
  ArrowUpRight,
  BookmarkSimple as Bookmark,
  BookOpenText as BookOpen,
  Brain,
  CaretDown as ChevronDown,
  CaretLeft as ChevronLeft,
  CaretRight as ChevronRight,
  CaretUp as ChevronUp,
  ChatCircle as MessageCircle,
  ClockCounterClockwise as History,
  Check,
  CircleNotch as LoaderCircle,
  CloudCheck as Cloud,
  Compass,
  Copy,
  DotsThree as Ellipsis,
  DownloadSimple as Download,
  FileArrowUp as FileUp,
  FileText,
  Folder,
  FolderOpen,
  FolderSimplePlus as FolderPlus,
  GearSix as Settings,
  HardDrives as HardDrive,
  Highlighter,
  Lightbulb,
  LinkSimple as Link,
  MagicWand as Wand,
  MagnifyingGlass as Search,
  Minus,
  Moon,
  NotePencil,
  Paperclip,
  PencilSimple as Pencil,
  Plus,
  Question as CircleHelp,
  Quotes as Quote,
  Scan as ScanLine,
  SidebarSimple as PanelLeft,
  Sparkle as Sparkles,
  Stop,
  SquaresFour as LayoutGrid,
  Stack as Layers,
  Sun,
  TextUnderline as Underline,
  Trash,
  UploadSimple as Upload,
  X,
} from '@phosphor-icons/react';

export const PanelRight = (props: IconProps) => <SidebarSimple mirrored {...props} />;

/** The Researcher mark: a page with a highlighted passage, and a second layer behind it for what is remembered. Same drawing as public/logo-mark.svg. */
export const Logo = (props: SVGProps<SVGSVGElement>) => <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
  <path fill="currentColor" fillRule="evenodd" d="M2 2h10l4 4v10H2zM6 8v4h6V8zM18 6h4v16H6v-4h12z" />
</svg>;
