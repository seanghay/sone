# Examples

Each file is a whole document. To run them in this repository, build it first (see [CONTRIBUTING.md](../CONTRIBUTING.md)):

```shell
npm run build
node examples/invoice.js
```

To start from one in your own project, copy the file and replace `fixtures.js` with your own fonts and images. CI runs all of them, so they work with the current version.

| [Invoice](invoice.js) | [Report](report.js) |
|---|---|
| <img src="output/invoice.png" alt="An invoice in Khmer and English" width="380"> | <img src="output/report-2.png" alt="A page of a report with a chart and a table" width="380"> |
| Khmer and English, a table, totals and a QR code | Bookmarks, links, a chart, text in columns and page numbers |

| [Certificate](certificate.js) | [Social image](social-image.js) |
|---|---|
| <img src="output/certificate-1.png" alt="A certificate" width="380"> | <img src="output/social-image.jpg" alt="An image for links to an article" width="380"> |
| A4 landscape, one file for each person, with names that shrink to fit | 1200 × 630, with a title that shrinks to fit |

There are over 60 smaller ones in the [visual tests](../test/visual/scenes), with [what they draw](../test/visual/expected).
