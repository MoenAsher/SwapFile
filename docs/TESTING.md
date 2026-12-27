# Testing Swapfile on real phones

About an hour. You don't need to read any code. Tick each box when what happens matches. If it
doesn't, leave the box empty, note the number, and carry on.

The site is https://swapfile.kanyattajunior.workers.dev. Words in **bold** are the words on the
screen. Items marked **iPhone only** or **Android only** can be skipped on the other phone. Items
marked **repeat** already passed on an iPhone in Chrome; do them again, but quickly.

## Before you start

- [ ] 1. Charge the phone, use Wi-Fi, and keep about 5 GB free.
- [ ] 2. Gather these on the phone: 10 camera clips (`.MTS`), 20 real photos (some held sideways,
      with location switched on), one HEIC photo (**iPhone only**) and one 48 MP photo if your
      phone takes them, and one short video filmed with the phone.
- [ ] 3. From the computer, send these to the phone (AirDrop for an iPhone; Google Drive or a cable
      for Android). They are in the project's `tests/fixtures` folder: `fifty.pdf`, `alpha.pdf`,
      `beta.pdf`, `form.pdf`, `scan.pdf`, `encrypted.pdf`, `tagged.mp3` and `sample.mts`.
- [ ] 4. On the computer, save a text file that says anything as `broken.jpg`, and send it too.
- [ ] 5. Send the big clip, `swapfile-big-test.mts` from the computer's Desktop (1.2 GB), by
      AirDrop or iCloud Drive (Google Drive or a cable for Android).
- [ ] 6. Write down the phone model, the system version and the browser.

## Install and offline

- [ ] 7. **iPhone only.** In Safari, open the site, then close the tab and open it again. Once, a
      strip says **Tap Share, then Add to Home Screen**. Press its X. It never comes back. (If you
      have used the site before, it may already have had its one turn: tick it and go on.)
- [ ] 8. **iPhone only.** In Safari: Share, then **Add to Home Screen**. The icon and the name
      **Swapfile** look right.
- [ ] 9. **iPhone only.** Remove that icon, and add it again from Chrome (the Share button is in
      the address bar). Same icon and name.
- [ ] 10. **Android only.** In Chrome, open **About** and press **Install app**. The app appears
      with the name **Swapfile**.
- [ ] 11. **Android only.** The icon fills its shape (circle or square) with nothing cut off.
      Long-press it: **Videos**, **Pictures**, **PDFs** and **Audio** are listed, and each opens its
      page.
- [ ] 12. Open the app from the icon. It fills the screen with no address bar, the clock and
      battery are readable at the top, and nothing sits under them.
- [ ] 13. Turn the phone sideways on the home page and on **Videos**. Nothing is hidden behind the
      notch or camera, and nothing scrolls sideways.
- [ ] 14. Still online, in the installed app, convert one photo, one HEIC photo (**iPhone only**),
      one camera clip and one PDF (**PDFs**, then **Compress PDF**). Each shows **Done** or a
      **Save** button. The first clip shows **Loading video engine** while it downloads.
- [ ] 15. Close the app completely, switch on airplane mode, and open it again. It opens. Convert a
      photo, a HEIC photo, a camera clip and a PDF again. All work.
- [ ] 16. A few days later, repeat item 15 without going online first. All still work.
- [ ] 17. After a new version has been put online (ask for one), open the app. A balloon says
      **New version ready** and **Restart to update.** Press **Restart**. If files are listed it
      asks **Restart to update?** first. The app reloads and the balloon is gone.
- [ ] 18. Open **About**, press **Clear cached engines**, then **Clear**. The list under
      **Engines on this device** says **Not downloaded yet**. Add a camera clip on **Videos**. A
      window called **Video engine** fills up, then says **Ready** and stays there, and **Clear
      list** and **Convert 1 file** don't move while it loads. Convert the clip. It works, and
      **About** says **On this device** for the engine.

## Pictures

- [ ] 19. **Pictures**, **Choose files**, pick a photo, **Convert 1 file**. On an iPhone,
      press **Share**, then **Save Image** in the sheet that opens: the photo is in Photos. On
      Android, press **Save** under the file: the photo is in Downloads and in your gallery.
- [ ] 20. Pick 20 photos at once and press **Convert 20 files**. All end **Done**, the page still
      scrolls while it works, and **Download all (.zip)** gives one file holding all of them.
- [ ] 21. Convert the 48 MP photo. It ends **Done**. If it fails, open **Settings**, set **Longest
      side** to **4096 px**, try again and report both results.
- [ ] 22. In **Settings** choose **AVIF** and convert one photo. It finishes. Note how many seconds
      it took.
- [ ] 23. The sideways photos come out the right way up.
- [ ] 24. In the gallery, open the details of a converted photo. There is no location, even with
      **Keep date & camera info** ticked.

## Video

- [ ] 25. **Videos**, **Choose files**. Camera clips (`.MTS`) can be picked; they aren't greyed
      out.
- [ ] 26. **Repeat.** Pick one clip. It is marked **Fast copy**. Press **Convert 1 file**. It takes
      seconds.
- [ ] 27. **Repeat.** On an iPhone, press **Share**, then **Save Video**. On Android, press **Save**
      under the file. The video plays in your gallery with sound.
- [ ] 28. **Repeat.** In **Settings** choose **720p**. Convert the same clip, then press **Convert
      again** until it has run five times. Each ends **Done** and the page never reloads. If it
      does, note on which run.
- [ ] 29. **iPhone only, repeat.** In **About**, tick **Use safer mode for re-encodes on this
      device** and do item 28 again. Then untick it.
- [ ] 30. Back to **Fast, keep quality**. Open **Advanced**, tick **Deinterlace** and convert a
      clip with movement in it. It ends **Done** and moving edges aren't striped. Untick it.
- [ ] 31. Pick 10 clips and press **Convert 10 files**. Leave the phone alone on the table. The
      screen stays on and all 10 end **Done**.
- [ ] 32. In **Settings** choose **Audio only** and convert one clip. The result plays and has the
      sound of the clip.
- [ ] 33. Choose **MP4** again. Pick `swapfile-big-test.mts` and press **Convert 1 file**. A window
      called **Large file** says the clip may be too large. Press **Try anyway**. Report how it
      ends: **Done** and playable, **Failed**, or the page reloading.

## Audio

- [ ] 34. **Audio**, pick a camera clip, leave **MP3** chosen and convert. The player under the file
      plays it.
- [ ] 35. Choose **FLAC**, press **Convert again**; then **OGG** the same way. Each either plays or
      says **Preview not supported in this browser**. Note which.
- [ ] 36. Clear the list, pick `tagged.mp3`, choose **M4A**, convert and **Save**. In a music app the
      title is **Test song**, the artist **Test artist**, and there is a cover picture.
- [ ] 37. **iPhone only.** **Share** a result, then **Save to Files**. The file is in Files and
      plays.

## PDF

Open **PDFs** and pick each tool from the list. Open the results and check them.

- [ ] 38. **Merge PDFs**: pick `alpha.pdf` and `beta.pdf`, press **Merge 2 PDFs**. 5 pages.
- [ ] 39. **Split PDF**: pick `beta.pdf`, open **Settings**, choose **Every page**, press **Split
      PDF**. Three files.
- [ ] 40. **Organize pages**: pick `fifty.pdf`. Drag a page by its dotted handle to a new place,
      drag one near the bottom of the screen so that the page scrolls, turn one, delete one, then
      press **Organize PDF**. The saved PDF matches what you saw, and scrolling stays smooth.
- [ ] 41. **Images to PDF**: pick 5 photos (HEIC ones on an iPhone), leave **A4**, press **Make
      PDF**. 5 upright A4 pages.
- [ ] 42. **PDF to images**: pick `alpha.pdf`, press **Convert 1 file**. One zip with 2 pictures.
- [ ] 43. **Compress PDF**: pick `scan.pdf`, in **Settings** choose **Strong**, convert. The row
      says how much smaller it is, and the pages are still readable.
- [ ] 44. **Add page numbers**: pick `fifty.pdf`, convert. Every page has its number at the bottom.
- [ ] 45. **Add a watermark**: pick `form.pdf`, type **Draft** under **Text** in **Settings**,
      convert. Every page is marked.

## Share target (Android only)

Use the installed app. Share from other apps with their own Share button. If a share ends on a page
called **Shared files** that stays there, note its sentence: **No files arrived with that share.**,
**The shared files couldn't be read. Try sharing them again.**, **The shared files couldn't be
saved. Your device may be low on storage.** or **The shared files couldn't be opened. Add them from
Home instead.**

- [ ] 46. Share one of each to **Swapfile**: a camera clip, a photo, `alpha.pdf` and `tagged.mp3`.
      **Swapfile** is in the share sheet every time, and the right page opens with the file listed.
- [ ] 47. Share an `.MTS` clip from the Files app, and another straight from the camera's card in a
      USB card reader. **Videos** opens with it. If **Swapfile** isn't offered, note which app you
      shared from.
- [ ] 48. Select two photos and share them together. **Pictures** opens with both, under their own
      names.
- [ ] 49. Share a clip, two photos and a PDF together. **Pictures** opens, and it says **1 file is
      waiting in Videos.** and **1 file is waiting in PDFs.** They are there when you open those
      pages.
- [ ] 50. Reload the page. The list is empty and stays empty: the shared files don't come back by
      themselves.
- [ ] 51. Share the big clip (1.2 GB). A page may say **Reading the shared files…** for a while,
      then **Videos** opens with it. Report how long it took, or what it said instead.
- [ ] 52. Start a slow conversion (**720p**, a long clip). While it runs, share a photo to
      **Swapfile**. Good: the phone asks before leaving and staying keeps the conversion going, or a
      second window opens. Report it if the conversion stops without any question.
- [ ] 53. In airplane mode, share a photo to **Swapfile**. It arrives.
- [ ] 54. Close the app completely, then share a photo to **Swapfile**. The app opens with it.
- [ ] 55. Last in this part. Leave the app installed. In Chrome, open the site, tap the icon left of
      the address, then **Cookies and site data**, and delete the data. Don't open Swapfile. Share a
      small photo to **Swapfile**: it says **Swapfile needs to be opened once before sharing to it.
      Open it, then share your files again.** Open Swapfile, share the photo again, and this time it
      arrives.

## Recovery and errors

- [ ] 56. **Repeat.** In the browser, not the installed app, start a **720p** conversion and reload
      the page while it runs (accept the warning if one shows). A window says **Conversion
      interrupted** and names the file. Press **Re-add files** and pick it again: **Files added
      again** appears and **720p** is still chosen.
- [ ] 57. On **Videos**, pick a photo (on Android, use **Show all files**). It says **This isn't a
      video file. Try the Pictures or Audio tool.**
- [ ] 58. On **Pictures**, pick `broken.jpg` with two real photos and convert. The broken one says
      **Failed** and **This file couldn't be read.** The other two end **Done**.
- [ ] 59. In **Compress PDF**, convert `encrypted.pdf`. It says **This PDF is password-protected.
      Unlocking is not supported.**
- [ ] 60. Start a **720p** conversion and press **Cancel** in the bottom bar. It stops at once, and
      **Convert 1 file** is back. Press it again: it works.

## Sending the results back

Copy this, fill it in and send it, with screenshots of anything wrong.

```
Phone and system version:
Browser:
Date:
Boxes not ticked (number, what you did, what happened):
Skipped, and why:
AVIF seconds (22):
FLAC and OGG previews (35):
Big clip (33):
Anything confusing or slow:
```
