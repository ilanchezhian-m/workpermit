"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

interface PasswordInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  leftIcon?: React.ReactNode;
  peekMs?: number;
}

export function PasswordInput({
  value,
  onChange,
  leftIcon,
  peekMs = 1000,
  className = "",
  onBlur,
  onKeyDown,
  onKeyUp,
  ...rest
}: PasswordInputProps) {
  const [manualVisible, setManualVisible] = useState(false);
  const [peeking, setPeeking] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  const prevValueRef = useRef(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    prevValueRef.current = value;
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const clearPeekTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    const prevVal = prevValueRef.current;
    const caretPos = e.target.selectionStart;

    onChange(e);

    // Briefly reveal typed character(s) for ~1s when actively typing (skip autofill/bulk paste or clear)
    if (!manualVisible) {
      const lenDiff = nextVal.length - prevVal.length;
      if (lenDiff >= 1 && lenDiff <= 2 && nextVal.length > 0) {
        setPeeking(true);
        clearPeekTimer();
        timerRef.current = setTimeout(() => {
          setPeeking(false);
          timerRef.current = null;
        }, peekMs);

        if (caretPos !== null) {
          requestAnimationFrame(() => {
            const el = inputRef.current;
            if (el && document.activeElement === el) {
              try {
                el.setSelectionRange(caretPos, caretPos);
              } catch {
                // ignore selection errors on unsupported input states
              }
            }
          });
        }
      } else if (nextVal.length === 0) {
        clearPeekTimer();
        setPeeking(false);
      }
    }

    prevValueRef.current = nextVal;
  };

  const updateCapsState = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    updateCapsState(e);
    onKeyDown?.(e);
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLInputElement>) => {
    updateCapsState(e);
    onKeyUp?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    clearPeekTimer();
    setPeeking(false);
    setCapsLockOn(false);
    onBlur?.(e);
  };

  const isVisible = manualVisible || peeking;
  const paddingLeft = leftIcon ? "pl-9" : "";

  return (
    <div>
      <div className="relative">
        {leftIcon && (
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
            {leftIcon}
          </div>
        )}
        <input
          ref={inputRef}
          {...rest}
          type={isVisible ? "text" : "password"}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onBlur={handleBlur}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={`${className} ${paddingLeft} pr-10`}
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            clearPeekTimer();
            setPeeking(false);
            setManualVisible((v) => !v);
          }}
          aria-label={manualVisible ? "Hide password" : "Show password"}
          title={manualVisible ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
        >
          {manualVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {capsLockOn && (
        <p className="mt-1 text-[11px] font-semibold text-amber-700">
          Caps Lock is ON
        </p>
      )}
    </div>
  );
}
