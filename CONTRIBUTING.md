# Contributing to Freewrite

Thanks for helping! You are free to post issues for bugs you find or ideas you have, and to tackle any open issue with a pull request. If it suits the direction of the tool, we'll be happy to bring it into the next build.

Freewrite is free software under the [GNU General Public License v3.0 or later](LICENSE). Before we can merge a pull request, two things are needed:

1. **Every commit is signed off** under the Developer Certificate of Origin (DCO).
2. **You have signed the Contributor License Agreement** (CLA), once.

Both are checked automatically on each pull request.

## 1. Sign off your commits (DCO)

The DCO is a short statement that you wrote the change, or otherwise have the right to submit it under the project's license. You certify it by adding a `Signed-off-by` line to each commit message, with your real name and the email of the commit author:

```text
Signed-off-by: Jane Doe <jane@example.com>
```

Git adds it for you with `-s`:

```bash
git commit -s -m "Fix the inspector layout"
```

Forgot? Fix the last commit with `git commit --amend -s --no-edit`, or every commit on your branch with `git rebase --signoff main`, then `git push --force-with-lease`.

The full text you certify, from <https://developercertificate.org/>:

```text
Developer Certificate of Origin
Version 1.1

Copyright (C) 2004, 2006 The Linux Foundation and its contributors.

Everyone is permitted to copy and distribute verbatim copies of this
license document, but changing it is not allowed.


Developer's Certificate of Origin 1.1

By making a contribution to this project, I certify that:

(a) The contribution was created in whole or in part by me and I
    have the right to submit it under the open source license
    indicated in the file; or

(b) The contribution is based upon previous work that, to the best
    of my knowledge, is covered under an appropriate open source
    license and I have the right under that license to submit that
    work with modifications, whether created in whole or in part
    by me, under the same open source license (unless I am
    permitted to submit under a different license), as indicated
    in the file; or

(c) The contribution was provided directly to me by some other
    person who certified (a), (b) or (c) and I have not modified
    it.

(d) I understand and agree that this project and the contribution
    are public and that a record of the contribution (including all
    personal information I submit with it, including my sign-off) is
    maintained indefinitely and may be redistributed consistent with
    this project or the open source license(s) involved.
```

## 2. Sign the CLA (once)

The [Contributor License Agreement](CLA.md) lets the project keep its options open: you keep the copyright in your work, and you give Loupystudio software, the maintainer, a broad license to use it, including the right to offer Freewrite under other licenses later. In return, the CLA commits that your contribution will always stay available under the GPL or another open source license.

On your first pull request, a bot posts a comment asking you to sign. Reply with this exact comment:

```text
I have read the CLA Document and I hereby sign the CLA
```

That's it: your signature is recorded and covers all your future pull requests. If the check does not refresh, comment `recheck`.

If you contribute as part of your job, make sure your employer agrees first (see section 6 of the CLA).

## Code from elsewhere

Only add third-party code, assets, fonts or sounds whose license is compatible with GPL-3.0 (for example MIT, BSD, ISC, Apache-2.0, MPL-2.0, LGPL or GPL-3.0). Mention the source and license in the pull request. New npm dependencies follow the same rule.

## Development

See the [README](README.md#development) for how to install, run and build Freewrite.
