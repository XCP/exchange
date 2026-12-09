/** Expand a valid JSON exponent token without a binary floating-point round trip. */
function expandScientificToken(token: string): string {
  const match = token.match(/^(-?)(\d+)(?:\.(\d*))?[eE]([+-]?\d+)$/);
  if (!match) return token;
  const [, sign, integer, fraction = "", rawExponent] = match;
  const exponent = Number(rawExponent);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1_000) return token;

  const digits = integer + fraction;
  const decimalIndex = integer.length + exponent;
  let expanded: string;
  if (decimalIndex <= 0) {
    expanded = `0.${"0".repeat(-decimalIndex)}${digits}`;
  } else if (decimalIndex >= digits.length) {
    expanded = digits + "0".repeat(decimalIndex - digits.length);
  } else {
    expanded = `${digits.slice(0, decimalIndex)}.${digits.slice(decimalIndex)}`;
  }
  const [rawWhole, rawFraction] = expanded.split(".");
  const whole = rawWhole.replace(/^0+(?=\d)/, "") || "0";
  const normalizedFraction = rawFraction?.replace(/0+$/, "") ?? "";
  expanded = normalizedFraction ? `${whole}.${normalizedFraction}` : whole;
  return `${sign}${expanded}`;
}

/**
 * Rewrite exponent-form JSON numbers without buffering the whole response.
 *
 * JSON numbers are the only tokens held between chunks; strings and structural
 * data pass through immediately. This keeps the API's historical no-scientific-
 * notation guarantee while preserving streaming and bounded memory use.
 */
export function fixScientificNotationStream(
  body: ReadableStream<Uint8Array>
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let inString = false;
  let escaped = false;
  let numberToken = "";

  const consume = (text: string, final = false): string => {
    const output: string[] = [];

    const flushNumber = () => {
      if (!numberToken) return;
      if (/[eE]/.test(numberToken)) {
        output.push(expandScientificToken(numberToken));
      } else {
        output.push(numberToken);
      }
      numberToken = "";
    };

    for (const character of text) {
      if (numberToken) {
        if (/[0-9eE+.-]/.test(character)) {
          numberToken += character;
          continue;
        }
        flushNumber();
      }

      if (inString) {
        output.push(character);
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') inString = false;
        continue;
      }

      if (character === '"') {
        inString = true;
        output.push(character);
      } else if (character === "-" || /[0-9]/.test(character)) {
        numberToken = character;
      } else {
        output.push(character);
      }
    }

    if (final) flushNumber();
    return output.join("");
  };

  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      const output = consume(decoder.decode(chunk, { stream: true }));
      if (output) controller.enqueue(encoder.encode(output));
    },
    flush(controller) {
      const output = consume(decoder.decode(), true);
      if (output) controller.enqueue(encoder.encode(output));
    },
  }));
}
