"use client";

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
};

export function SearchField({ value, onChange, placeholder = "Search…", className = "" }: Props) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      spellCheck={false}
      autoComplete="off"
      className={`w-full max-w-md rounded border border-[#2a3a51] bg-[#0c121c] px-3 py-1.5 text-sm text-[#e8eef6] placeholder:text-[#6d7f9c] focus:border-[#8a7028] focus:outline-none ${className}`}
    />
  );
}