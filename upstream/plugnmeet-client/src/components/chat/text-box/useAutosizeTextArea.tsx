import { RefObject, useEffect } from 'react';

/**
 * Pure height math for the autosize effect, kept separate so it stays
 * directly unit-testable.
 */
export const computeAutosizeHeight = (
  scrollHeight: number,
  boxSizing: string,
  borderTopWidth: number,
  borderBottomWidth: number,
): number =>
  boxSizing === 'border-box' ? scrollHeight + borderTopWidth + borderBottomWidth : scrollHeight;

export const useAutosizeTextArea = (
  textAreaRef: RefObject<HTMLTextAreaElement | null>,
  value: string,
) => {
  useEffect(() => {
    const textArea = textAreaRef.current;
    // A hidden (display: none) element has no layout and scrollHeight === 0;
    // measuring it would permanently lock the inline height to 0px. Skip and
    // keep the CSS class height until the element is visible again.
    if (textArea && textArea.getClientRects().length > 0) {
      // Get the computed style of the textarea
      const style = window.getComputedStyle(textArea);

      // We need to reset the height momentarily to get the correct scrollHeight for the textarea
      textArea.style.height = '0px';
      const scrollHeight = textArea.scrollHeight;

      const newHeight = computeAutosizeHeight(
        scrollHeight,
        style.getPropertyValue('box-sizing'),
        parseInt(style.getPropertyValue('border-top-width'), 10),
        parseInt(style.getPropertyValue('border-bottom-width'), 10),
      );

      // We then set the height directly, outside of the render loop
      // Trying to set this with state or a ref will produce an incorrect value.
      textArea.style.height = newHeight + 'px';
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [textAreaRef, value]);
};
