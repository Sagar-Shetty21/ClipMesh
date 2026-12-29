import { Monitor, Smartphone, Laptop } from 'lucide-react';
import type { Platform } from '../../types';

interface DeviceIconProps {
  platform: Platform | string;
  size?: number;
  className?: string;
}

export function DeviceIcon({ platform, size = 18, className }: DeviceIconProps) {
  switch (platform) {
    case 'macos':   return <Laptop size={size} className={className} />;
    case 'windows': return <Monitor size={size} className={className} />;
    case 'linux':   return <Monitor size={size} className={className} />;
    default:        return <Smartphone size={size} className={className} />;
  }
}
