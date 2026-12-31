import {
  AppWindow,
  Code2,
  FileText,
  Globe,
  Image as ImageIcon,
} from "lucide-react";
import type { ItemType } from "../types/pebble";

interface TypeIconProps {
  type: ItemType;
  className?: string;
}

export function TypeIcon({ type, className = "w-4 h-4" }: TypeIconProps) {
  switch (type) {
    case "website":
      return <Globe className={className} />;
    case "article":
      return <FileText className={className} />;
    case "image":
      return <ImageIcon className={className} />;
    case "software":
      return <AppWindow className={className} />;
    case "snippet":
      return <Code2 className={className} />;
  }
}
