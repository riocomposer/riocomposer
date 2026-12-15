import { ChevronRight, Star } from "lucide-react";
import type { MenuItem } from "../../../menu/types";
import { cn } from "../../../styling/cn";

export type FlatMenuItem = MenuItem & {
  level: number;
  parentId?: string;
  isExpanded?: boolean;
  hasChildren: boolean;
};

export type MenuItemComponentProps = {
  item: FlatMenuItem;
  index: number;
  isSelected: boolean;
  onToggleExpanded: (itemId: string) => void;
  itemRef: (el: HTMLButtonElement | null) => void;
  "data-testid"?: string;
};

export const MenuItemComponent = ({
  item,
  isSelected,
  onToggleExpanded,
  itemRef,
  "data-testid": testId,
}: MenuItemComponentProps) => {
  const IconComponent = item.icon;

  return (
    <button
      ref={itemRef}
      type="button"
      disabled={item.disabled}
      className={cn(
        "flex w-full cursor-pointer items-center gap-3 rounded-md py-2 pr-3 text-left text-sm disabled:cursor-default disabled:opacity-50",
        isSelected
          ? "bg-primary text-primary-foreground"
          : "hover:bg-muted hover:text-foreground",
      )}
      style={{ paddingLeft: `${12 + item.level * 16}px` }}
      onClick={() => {
        if (item.hasChildren) {
          onToggleExpanded(item.id);
        } else {
          item.onExecute?.();
        }
      }}
      data-testid={testId}
    >
      {IconComponent && <IconComponent size={16} className="shrink-0" />}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{item.label}</div>
        {item.subtitle && (
          <div
            className={cn(
              "truncate text-xs",
              isSelected
                ? "text-primary-foreground/80"
                : "text-muted-foreground",
            )}
          >
            {item.subtitle}
          </div>
        )}
      </div>
      {item.star && (
        // biome-ignore lint/a11y/useSemanticElements: a button cannot sit inside the row's button
        <span
          role="button"
          tabIndex={-1}
          aria-label={item.star.title}
          aria-pressed={item.star.on}
          title={item.star.title}
          className="shrink-0 rounded p-1 hover:bg-foreground/10"
          onClick={(event) => {
            event.stopPropagation();
            item.star?.onToggle();
          }}
          onKeyDown={undefined}
        >
          <Star size={14} className={item.star.on ? "fill-current" : ""} />
        </span>
      )}
      {item.hint && (
        <kbd
          className={cn(
            "shrink-0 font-mono text-xs",
            isSelected ? "text-primary-foreground/80" : "text-muted-foreground",
          )}
        >
          {item.hint}
        </kbd>
      )}
      {item.hasChildren && (
        <ChevronRight
          size={12}
          className={cn(
            "shrink-0 transition-transform",
            item.isExpanded ? "rotate-90" : "rotate-0",
          )}
        />
      )}
    </button>
  );
};
