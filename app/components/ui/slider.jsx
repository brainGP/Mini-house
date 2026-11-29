'use client';

import * as SliderPrimitive from '@radix-ui/react-slider';

// shadcn/ui Radix Slider composition, styled with the existing project CSS.
export function Slider({ className = '', 'aria-label': ariaLabel, ...props }) {
  return <SliderPrimitive.Root className={`ui-slider ${className}`} {...props}>
    <SliderPrimitive.Track className="ui-slider-track"><SliderPrimitive.Range className="ui-slider-range" /></SliderPrimitive.Track>
    <SliderPrimitive.Thumb className="ui-slider-thumb" aria-label={ariaLabel} />
  </SliderPrimitive.Root>;
}
