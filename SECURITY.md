# Security

Swapfile has no server, no accounts and no file upload. Files are read and converted in the browser,
and the site itself is static files. The converter for video is downloaded from the jsDelivr CDN and
checked against a pinned SHA-256 hash before it runs.

## Reporting a problem

Open an issue at https://github.com/MoenAsher/SwapFile/issues with the browser, the device and the
steps to reproduce it. If the details shouldn't be public yet, leave them out and ask for a private
way to send them.

Please don't attach personal files. A description of the file (format, size, camera) is enough.

Only the latest version, the one on the live site, gets fixes.
