# QuietTags

**When a visitor opts out, do your ad tags actually stop?**

QuietTags opens your site in a real browser, once as an ordinary visitor and once with [Global Privacy Control](https://globalprivacycontrol.org) turned on. It then tells you which ad tags kept sending, what loaded each one, and how to stop it. If your site has a consent banner, it also presses the decline button and checks that the choice holds on the next page.

It runs on production, on staging behind a password, and on localhost. Nothing you test is sent to us.

```bash
npx --allow-git=root github:quiettags/quiettags yoursite.com
```

```
  https://shop.example/  desktop, production

  2 of 5 ad tags kept sending after the opt-out.

  Kept sending after the opt-out
  ✗ Meta Pixel  1234567890123456
    Loaded by: Script in the page’s HTML, line 48
  ✗ TikTok Pixel  C4EXAMPLE
    Loaded by: Google Tag Manager, container GTM-EXAMPLE (custom HTML tag, ID 12)

  Went quiet
  ✓ Google Ads
  ✓ Microsoft Advertising (UET)
  ✓ Pinterest Tag
```

You need Node 20 or newer and Google Chrome (or Chromium, Edge or Brave). There are no other dependencies. The command gets the tool from this repository, and npm 12 does that only with `--allow-git=root`.

## Write the fix, and prove it works

```bash
npx --allow-git=root github:quiettags/quiettags yoursite.com --fix quiet.js
```

This writes a short, readable script that keeps the loud tags quiet for visitors who opted out. It then opens your pages again with the script in place, so you know the result before you change anything. Paste it as the first script in `<head>`.

Treat it as a stopgap. The lasting fix is to change each tag where it is loaded, which is what “Loaded by” is for.

## Test a Tag Manager change before you publish it

Save your change as a version in Google Tag Manager without publishing it. Under Versions, choose More Actions, then Share Preview, and copy the link.

```bash
npx --allow-git=root github:quiettags/quiettags yoursite.com --gtm-draft "https://..."
```

This opens your live site with the draft in place of the published container. Your visitors still get the published one. The link opens your draft for anyone who has it, so keep it private. QuietTags sends it to Google and to nobody else, and leaves it out of every result.

## Fail the build when a tag gets loud

```yaml
# .github/workflows/opt-out.yml
name: Opt-out test
on:
  pull_request:
  schedule:
    - cron: '0 6 * * 1' # every Monday
jobs:
  quiettags:
    runs-on: ubuntu-latest
    steps:
      - uses: quiettags/quiettags@v1
        with:
          url: https://staging.yoursite.com
          pages: 5
          environment: staging
          header: 'x-staging-key: ${{ secrets.STAGING_KEY }}'
```

Private headers, cookies and passwords go to the site you are testing and never to the third parties on it.

Any other pipeline works the same way:

```bash
npx --allow-git=root github:quiettags/quiettags https://staging.yoursite.com --pages 5 --env staging --fail-on loud
```

The machine needs Node 20 or newer and Chrome, Chromium, Edge or Brave. In a container, Chrome often can’t start its sandbox. If you trust the pages you are testing, set `QUIETTAGS_NO_SANDBOX=1`.

| Exit code | Meaning |
| --- | --- |
| 0 | The opt-out held |
| 1 | At least one ad tag kept sending |
| 2 | The test could not run, for example because the site blocked it |

## Options

| Option | What it does |
| --- | --- |
| `--pages 5` | Test this many pages, picked for variety |
| `--path /checkout` | Also test this page. Repeat for more |
| `--mobile` | Use a phone-sized screen and mobile Chrome |
| `--samples 3` | Repeat each visit, to catch tags that fire at random |
| `--gtm-draft "link"` | Use a Tag Manager version that isn’t published yet |
| `--no-decline` | Skip pressing the banner’s decline button |
| `--header "Name: value"` | Send a header to your own site only |
| `--cookie name=value` | Set a cookie on your own site |
| `--auth user:password` | Answer a browser password prompt |
| `--env staging` | Label the result |
| `--json file` | Save everything, including the evidence |
| `--markdown file` | Save a summary |
| `--fail-on limited` | Also fail when a tag still sends in restricted mode |
| `--fix file.js` | Write a stopgap script and test it |
| `--inject file.js` | Test your own script the same way |
| `--upload` | Add the result to your [evidence log](https://quiettags.com/pricing) |

Test a list of sites with `npx --allow-git=root github:quiettags/quiettags batch sites.txt --out results.csv`. It ends with totals that name no site: how many kept sending, which tags, and what loaded them. Add `--json totals.json` to keep them, `--polite` to skip sites whose `robots.txt` turns robots away, and `--at-once 1` on a small machine.

## What the results mean

| Result | Meaning |
| --- | --- |
| **Kept sending** | The tag sent data to an ad company after the opt-out |
| **Restricted mode** | It still sent a request, but marked it as limited, such as Meta’s Limited Data Use or Google’s consent mode |
| **Library loaded** | The tag’s code loaded but reported nothing |
| **Went quiet** | It fired for the ordinary visitor and not after the opt-out |
| **Check these** | Analytics and similar services. These are fine if they work for you alone and don’t reuse the data |

## What it can’t see

- Data your server sends directly to an ad company, such as through a conversions API.
- Mobile apps.
- Tags that appear only after a purchase or a login, unless you give it a way in.
- Behavior that depends on location. Many consent tools apply the opt-out only in some US states, and Google's tag holds back in some states but not in California. So run the test from the place you care about.

Some sites block automated browsers. QuietTags says so plainly instead of guessing, and it does not try to get around the block. It identifies itself as `QuietTags/1.0` in the user agent.

This is a technical test. It is not legal advice, and a clean result does not mean you comply with any law.

## Use it from code

```js
import { Browser, scan } from 'quiettags';

const browser = await Browser.launch();
const result = await scan(browser, { url: 'https://yoursite.com', pages: 3 });
console.log(result.verdict.headline);
await browser.close();
```

## What pixels do by themselves

We put nine common ad pixels on test pages, exactly as their makers hand them out, and opened them from California. With the opt-out signal on, all nine kept sending. Google's tag holds back by itself in other states, such as Texas, but not in California. The pages and the scripts are in `research/`, and the results are in [Do ad pixels honor GPC on their own?](https://quiettags.com/guides/do-ad-pixels-honor-gpc)

## License

MIT. The pixels in `research/` belong to their makers. The list of services in `src/vendors.js` is written by hand. If a tag is missing or wrong, please open an issue with the address it sends to.
