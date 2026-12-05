import { type KeyboardEvent, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@bill-splitter/ui/components/button";
import { Input } from "@bill-splitter/ui/components/input";

interface ParticipantChipInputProps {
  value: string[];
  onChange: (participants: string[]) => void;
  label?: string;
  placeholder?: string;
}

export function ParticipantChipInput({
  value,
  onChange,
  label = "Participants",
  placeholder = "Add participant",
}: ParticipantChipInputProps) {
  const [inputValue, setInputValue] = useState("");
  const [duplicate, setDuplicate] = useState(false);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  function tryAdd(raw: string) {
    const trimmed = raw.trim().replace(/,$/, "").trim();
    if (!trimmed) return;
    if (value.includes(trimmed)) {
      setDuplicate(true);
      setTimeout(() => setDuplicate(false), 1500);
      return;
    }
    onChange([...value, trimmed]);
    setInputValue("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      tryAdd(inputValue);
    } else if (e.key === ",") {
      e.preventDefault();
      tryAdd(inputValue);
    }
  }

  function handleChange(raw: string) {
    if (raw.endsWith(",")) {
      tryAdd(raw);
    } else {
      setInputValue(raw);
      setDuplicate(false);
    }
  }

  function remove(name: string) {
    onChange(value.filter((p) => p !== name));
  }

  return (
    <div className="space-y-2">
      {label && (
        <label htmlFor={inputId} className="text-xs font-bold text-muted-foreground">
          {label} ({value.length})
        </label>
      )}

      {/* Chips */}
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((p) => (
            <span
              key={p}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/80 px-2.5 py-1 text-xs font-bold"
            >
              <span
                className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[0.6rem] font-black text-primary"
                aria-hidden="true"
              >
                {p.charAt(0).toUpperCase()}
              </span>
              {p}
              <button
                type="button"
                onClick={() => remove(p)}
                aria-label={`Remove ${p}`}
                className="relative ml-0.5 opacity-60 transition-opacity hover:opacity-100 after:absolute after:-inset-2 after:content-['']"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Input + Add button */}
      <div className="flex gap-2">
        <Input
          id={inputId}
          ref={inputRef}
          value={inputValue}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-invalid={duplicate}
          className="min-h-11 flex-1"
        />
        <Button
          type="button"
          variant="outline"
          size="touch"
          onClick={() => tryAdd(inputValue)}
          aria-label="Add participant"
        >
          Add
        </Button>
      </div>
      {duplicate && (
        <p className="text-[0.7rem] text-destructive" role="alert">
          Participant already added.
        </p>
      )}
    </div>
  );
}
