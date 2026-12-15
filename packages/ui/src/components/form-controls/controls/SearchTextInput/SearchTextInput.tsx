import { Search } from "lucide-react";
import type React from "react";
import { forwardRef } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../InputGroup/InputGroup";

export type SearchTextInputProps = Omit<
  React.ComponentProps<"input">,
  "size"
> & {
  hasError?: boolean;
};

/** A TextInput with a search icon. `className` styles the field; other props go to the input. */
const SearchTextInput = forwardRef<HTMLInputElement, SearchTextInputProps>(
  ({ className, type = "search", hasError, ...props }, ref) => (
    <InputGroup className={className} hasError={hasError}>
      <InputGroupAddon>
        <Search size={14} />
      </InputGroupAddon>
      <InputGroupInput ref={ref} type={type} data-slot="input" {...props} />
    </InputGroup>
  ),
);

SearchTextInput.displayName = "SearchTextInput";

export { SearchTextInput };
