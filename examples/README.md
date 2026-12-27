# Examples

Each file is a whole document. To run them in this repository, build it first (see [CONTRIBUTING.md](../CONTRIBUTING.md)):

```shell
npm run build
node examples/invoice.js
```

To start from one in your own project, copy the file and replace `fixtures.js` with your own fonts and images. CI runs all of them, so they work with the current version.

<img src="output/cover.webp" alt="The four examples side by side" width="100%">

- **[Invoice](invoice.js):** Khmer and English, a table with lines between rows, totals and a QR code. [Image](output/invoice.png)
- **[Report](report.js):** a chart made of boxes, text in columns, bookmarks, links and page numbers. [Page 1](output/report-1.png), [page 2](output/report-2.png)
- **[Certificate](certificate.js):** A4 landscape, one file for each person, with names that shrink to fit and a pattern drawn as a path. [Image](output/certificate-1.png)
- **[Social image](social-image.js):** 1200 × 630, with a title that shrinks to fit and a photo that looks printed. [Image](output/social-image.jpg)

There are over 60 smaller ones in the [visual tests](../test/visual/scenes), with [what they draw](../test/visual/expected).
