# Security policy

## Supported versions

Security fixes go into the latest release.

## Reporting a vulnerability

Please do not open a public issue. Use [GitHub's private vulnerability reporting](https://github.com/seanghay/sone/security/advisories/new) and include:

- the version of Sone, and whether it runs natively or as WebAssembly
- a small example that shows the problem
- what an attacker could do with it

## Scope

Fonts, images and SVGs passed to Sone may come from untrusted sources. Crashes, excessive memory use, file access or network requests caused by them are security issues.

`Photo` and `Font.load()` read any path or URL they are given. Check values that come from users before passing them on.
