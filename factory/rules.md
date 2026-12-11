# Factory rules

Lessons that must not be learned twice. The builder and every reviewer read this file.
`/factory rework` adds a line here when a person's note could have been caught by a reviewer or a
script. One rule per line:

`- [reviewer] Rule. Why: consequence when broken. (source)`

## Compatibility — review-api

- [api] A shared component's default behaviour must not change. Why: every consumer that relied on the default changes without a line of its own code changing. (seed)
- [api] A new behaviour is opt-in through a prop that is off by default. Why: a change switched on by default has already broken consumer customizations. (seed)
- [api] Nothing in the framework names or imports a consumer application. Why: a framework release starts to depend on one application; other hosts get code that cannot work for them. (seed)
- [api] No reference to a package version that is not released. Why: consumer builds fail on install. (seed)

## Choice of solution — review-clean

- [clean] Use an existing `Vc*` component before a raw `<button>`, `<input>` or `<select>`. Why: two looks and two behaviours for one control; framework fixes no longer reach the screen. (seed)
- [clean] Prefer a platform feature (flex-wrap, CSS, a native attribute) over code that imitates it. Why: less to maintain and no measuring logic to go wrong. (seed)
- [clean] `build.md` names the alternative that was rejected. Why: a maintainer cannot tell a deliberate choice from the first thing that worked. (seed)

## Interface — review-ui

- [ui] Every new state or prop has a story. Why: interface defects were found by hand in Storybook while unit tests were green. (seed)
- [ui] Colors come from theme custom properties, never literals. Why: literals ignore the dark theme and white-labelling. (seed)

## Correctness — review-code and the builder

- [code] "Done" means the command ran and passed in this session, with the result line quoted. Why: work declared done without a run was the fourth most common correction. (seed)
- [code] A bug fix starts with a test that fails without the fix. Why: fixes that did not hold came back as the same bug. (seed)
- [code] A defect is reported only after it is traced to a line or reproduced. Why: false defect reports cost a person's time to disprove. (seed)
- [code] Stay inside the spec's file list or explain the extra file in `build.md`. Why: changes outside the task were a recurring correction. (seed)
- [ui] A screenshot that shows a spinner, an empty frame or the wrong state is not evidence: name the file and do not pass the state it was meant to show. Why: round 2 of 001 passed `With Error` on a picture of the Storybook loader. (001-textarea-readonly)
- [ui] A behaviour criterion (click, typing, focus, keyboard, scroll, selection) is met only by a story `play` function that asserts it; "a person should try" is not evidence. Why: 001 was escalated with scroll, selection and focus on the read-only field verified by nobody. (001-textarea-readonly)
