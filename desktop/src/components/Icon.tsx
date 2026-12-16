import {
  ArrowUp,
  Bell,
  Coins,
  Footprints,
  GitCompareArrows,
  Pause,
  PencilLine,
  Play,
  MessageSquareMore,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Folder,
  FolderHeart,
  Grid2x2,
  Heart,
  History,
  Image,
  LayoutDashboard,
  Maximize2,
  MessageCircle,
  Mic,
  Monitor,
  Moon,
  Palette,
  Paperclip,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Target,
  Timer,
  TrendingUp,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react';

export type IconName =
  | 'steps'
  | 'compare'
  | 'pause'
  | 'pencil'
  | 'play'
  | 'coins'
  | 'quick'
  | 'mic'
  | 'companionship'
  | 'close'
  | 'expand'
  | 'focus'
  | 'appearance'
  | 'attach'
  | 'chat'
  | 'tasks'
  | 'plus'
  | 'send'
  | 'work'
  | 'stop'
  | 'memory'
  | 'skills'
  | 'history'
  | 'progress'
  | 'settings'
  | 'briefing'
  | 'profile'
  | 'bell'
  | 'sun'
  | 'moon'
  | 'monitor'
  | 'sparkles'
  | 'palette'
  | 'compass'
  | 'grid'
  | 'image'
  | 'check'
  | 'sliders'
  | 'projects'
  | 'clock'
  | 'journal'
  | 'search'
  | 'chevron-left'
  | 'chevron-right'
  | 'folder'
  | 'target';

const icons: Record<IconName, LucideIcon> = {
  mic: Mic,
  companionship: Heart,
  close: X,
  expand: Maximize2,
  focus: Timer,
  appearance: Palette,
  attach: Paperclip,
  chat: MessageCircle,
  tasks: CheckCircle2,
  plus: Plus,
  send: ArrowUp,
  quick: MessageSquareMore,
  coins: Coins,
  steps: Footprints,
  compare: GitCompareArrows,
  pause: Pause,
  pencil: PencilLine,
  play: Play,
  work: Workflow,
  stop: Square,
  memory: Brain,
  skills: Sparkles,
  history: History,
  progress: TrendingUp,
  settings: Settings,
  briefing: LayoutDashboard,
  profile: Brain,
  bell: Bell,
  sun: Sun,
  moon: Moon,
  monitor: Monitor,
  sparkles: Sparkles,
  palette: Palette,
  compass: Compass,
  grid: Grid2x2,
  image: Image,
  check: Check,
  sliders: SlidersHorizontal,
  projects: FolderHeart,
  clock: Clock,
  journal: BookOpen,
  search: Search,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  folder: Folder,
  target: Target,
};

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  const Component = icons[name];
  return <Component size={size} strokeWidth={1.75} aria-hidden="true" className={className} />;
}
