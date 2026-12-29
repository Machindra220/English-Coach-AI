import {
  BarChart3,
  BookOpen,
  CircleHelp,
  GraduationCap,
  History,
  LayoutDashboard,
  type LucideIcon,
  Mic,
  NotebookPen,
  PenLine,
  Presentation,
  Settings,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Phase in which the module arrives; undefined = available now. */
  comingIn?: string;
}

export const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/practice", label: "Voice Practice", icon: Mic },
  { to: "/presentation", label: "AI Presentation Coach", icon: Presentation },
  { to: "/learning", label: "AI Learning Studio", icon: GraduationCap },
  { to: "/history", label: "Practice History", icon: History },
  { to: "/mistakes", label: "Mistake Notebook", icon: NotebookPen },
  { to: "/vocabulary", label: "Vocabulary", icon: BookOpen },
  { to: "/analytics", label: "Progress Analytics", icon: BarChart3 },
  { to: "/writing", label: "Writing Practice", icon: PenLine },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/guide", label: "How to Use", icon: CircleHelp },
];
