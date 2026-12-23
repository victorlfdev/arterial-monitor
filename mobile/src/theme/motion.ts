import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

export const motion = {
  fast: 150,
  base: 250,
  slow: 400,
} as const;

/** `true` quando a pessoa pediu "reduzir movimento" no sistema. */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(value => active && setReduce(!!value))
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);

  return reduce;
}
