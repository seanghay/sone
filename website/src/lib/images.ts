/** The pictures of the documents in `examples`, which the README shows too. */
const images = import.meta.glob<{ default: ImageMetadata }>(
  "../../../examples/output/*.{png,jpg}",
  { eager: true },
);
export const getImage = (name: string) =>
  images[`../../../examples/output/${name}`].default;
