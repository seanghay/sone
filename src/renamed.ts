/**
 * What `sone` exported in 1.4 and has another name or place now. Without these,
 * an import would fail and not say why.
 */

const renamed = (name: string, use: string) => (): never => {
  throw new Error(`${name}() has another name in Sone 2. Use ${use}.`);
};

const moved = (name: string, from: string) => (): never => {
  throw new Error(
    `${name}() has moved in Sone 2. Use import { ${name} } from "${from}".`,
  );
};

/** @deprecated Use `sone(node, config).canvas()`. */
export const render = renamed("render", "sone(node, config).canvas()");

/** @deprecated Use `sone(node, config).pages()`. */
export const renderPages = renamed("renderPages", "sone(node, config).pages()");

/** @deprecated Use `sone(node, config).canvasWithMetadata()`. */
export const renderWithMetadata = renamed(
  "renderWithMetadata",
  "sone(node, config).canvasWithMetadata()",
);

/** @deprecated Import it from `sone/qrcode`. */
export const qrcode = moved("qrcode", "sone/qrcode");

/** @deprecated Import it from `sone/dataset`. */
export const toYoloDataset = moved("toYoloDataset", "sone/dataset");

/** @deprecated Import it from `sone/dataset`. */
export const toCocoDataset = moved("toCocoDataset", "sone/dataset");
