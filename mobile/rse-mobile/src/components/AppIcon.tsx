import React from 'react';
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Heart,
  Info,
  KeyRound,
  LogOut,
  MessageCircle,
  PlayCircle,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react-native';

export type AppIconName =
  | 'calendar'
  | 'plus'
  | 'check'
  | 'alert'
  | 'key'
  | 'bell'
  | 'info'
  | 'logout'
  | 'chevron-right'
  | 'close'
  | 'heart'
  | 'comment'
  | 'video'
  | 'file'
  | 'verified';

interface AppIconProps {
  name: AppIconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  filled?: boolean;
}

export function AppIcon({ name, size = 20, color = '#182230', strokeWidth = 2, filled = false }: AppIconProps) {
  switch (name) {
    case 'calendar':
      return <CalendarDays size={size} color={color} strokeWidth={strokeWidth} />;
    case 'plus':
      return <Plus size={size} color={color} strokeWidth={strokeWidth} />;
    case 'check':
      return <ClipboardCheck size={size} color={color} strokeWidth={strokeWidth} />;
    case 'alert':
      return <ShieldAlert size={size} color={color} strokeWidth={strokeWidth} />;
    case 'key':
      return <KeyRound size={size} color={color} strokeWidth={strokeWidth} />;
    case 'bell':
      return <Bell size={size} color={color} strokeWidth={strokeWidth} />;
    case 'info':
      return <Info size={size} color={color} strokeWidth={strokeWidth} />;
    case 'logout':
      return <LogOut size={size} color={color} strokeWidth={strokeWidth} />;
    case 'chevron-right':
      return <ChevronRight size={size} color={color} strokeWidth={strokeWidth} />;
    case 'close':
      return <X size={size} color={color} strokeWidth={strokeWidth} />;
    case 'heart':
      return (
        <Heart
          size={size}
          color={color}
          strokeWidth={strokeWidth}
          fill={filled ? color : 'transparent'}
        />
      );
    case 'comment':
      return <MessageCircle size={size} color={color} strokeWidth={strokeWidth} />;
    case 'video':
      return <PlayCircle size={size} color={color} strokeWidth={strokeWidth} />;
    case 'file':
      return <FileText size={size} color={color} strokeWidth={strokeWidth} />;
    case 'verified':
      return <CheckCircle2 size={size} color={color} strokeWidth={strokeWidth} />;
  }
}
