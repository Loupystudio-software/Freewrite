# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

This policy covers the Windows programs Freewrite publishes on its [Releases](https://github.com/Loupystudio-software/Freewrite/releases) page: `freewrite.setup.exe`, `freewrite.portable.exe` and the `Freewrite.exe` inside `freewrite.zip`.

## What gets signed

- Only binaries built from this repository's source code are signed. They are built by the GitHub Actions workflow [`.github/workflows/nightly.yml`](.github/workflows/nightly.yml), which is part of the source code. Nothing built on a personal computer is signed.
- Every build carries the product name `Freewrite` and the same version number across all of its files (see [Versions](README.md#versions)).
- Third-party libraries bundled with Freewrite (such as Electron) keep their own upstream signatures, or are shipped unsigned when upstream does not sign them. We do not sign software we did not build.
- Every signing request is approved by hand by an approver listed below. Nothing is signed automatically.

## Team roles

| Role | What it means | Members |
|---|---|---|
| Committers and reviewers | Can change the source code without further review, and review every change from anyone else (pull requests) before it is merged | [Loupyboy](https://github.com/Loupyboy) |
| Approvers | Approve each signing request, after checking that the build comes from a reviewed commit of this repository | [Loupyboy](https://github.com/Loupyboy) |

The current members of the Loupystudio organization are listed at <https://github.com/orgs/Loupystudio-software/people>. Everyone in these roles uses multi-factor authentication on GitHub and on SignPath.

Contributors outside these roles send changes as pull requests; each one is reviewed by a reviewer before it is merged (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## Privacy policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

In practice, Freewrite only connects to a collaboration server when you choose to host or join a room. It then sends your project to that server and to the other people in the room, so that you can edit together. The server is the one you or your team run (the desktop app can host it for you); Freewrite has no central server, no account system, no analytics and no automatic update checks.

The web version on <https://loupystudio-software.github.io/Freewrite/> is hosted by GitHub Pages, under [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Reporting a problem

If you find a signed Freewrite binary that does not come from this repository, or a signature you think is wrong, please open an issue on <https://github.com/Loupystudio-software/Freewrite/issues>.
