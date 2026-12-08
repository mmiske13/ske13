/**
 * Built-in Angular review rules. `ske13 init` copies them to ~/.ske13/rules/angular.md, where the
 * developer edits them; the personal copy then replaces this text.
 */
export function angularRules(major?: number): string {
  const modern = major === undefined || major >= 17;
  const sections: string[] = [
    `# Angular rules${major ? ` (Angular ${major})` : ''}`,
    `## Components and structure
- [angular/standalone] New components, directives and pipes are standalone; no new NgModules.
- [angular/inject] Use \`inject()\` instead of constructor parameter injection in new code.
- [angular/onpush] Components use \`ChangeDetectionStrategy.OnPush\`.
- [angular/thin-components] Components handle presentation; data access and business logic live in services.
- [angular/inputs-outputs] Use \`input()\`, \`output()\` and \`model()\` functions for new components${modern ? '' : ' when the Angular version supports them'}.`,
    `## State and reactivity
- [angular/signals-state] Local and shared UI state uses signals (\`signal\`, \`computed\`, \`linkedSignal\`); avoid mutable fields that templates read.
- [angular/effect-misuse] Do not use \`effect()\` to copy one signal into another; use \`computed\` or \`linkedSignal\`.
- [angular/subscriptions] Every manual \`subscribe()\` is cleaned up (\`takeUntilDestroyed\`, \`DestroyRef\`), or replaced by \`toSignal\` / the \`async\` pipe.
- [angular/no-nested-subscribe] No subscribe inside subscribe; use RxJS operators (\`switchMap\`, \`concatMap\`, \`exhaustMap\`).`,
    `## Templates
- [angular/control-flow] Use built-in control flow (\`@if\`, \`@for\`, \`@switch\`, \`@defer\`) instead of \`*ngIf\` / \`*ngFor\`${modern ? '' : ' (Angular 17+)'}.
- [angular/for-track] Every \`@for\` has a meaningful \`track\` expression (an id, not \`$index\`, for lists that change).
- [angular/template-logic] No function calls or heavy logic in templates; use \`computed\` signals or pure pipes.
- [angular/no-innerhtml] Avoid \`[innerHTML]\` and \`bypassSecurityTrust*\`; if unavoidable, explain why the content is safe.`,
    `## Types and forms
- [ts/no-any] No \`any\`; use precise types, \`unknown\` plus narrowing, or generics.
- [angular/typed-forms] Reactive forms are typed (\`FormControl<T>\`, \`NonNullableFormBuilder\`); no \`UntypedFormGroup\` in new code.
- [ts/null-safety] No non-null assertions (\`!\`) to silence the compiler without a reason.`,
    `## Performance
- [angular/lazy-routes] Feature routes are lazy-loaded (\`loadComponent\` / \`loadChildren\`).
- [angular/defer] Heavy, below-the-fold UI uses \`@defer\` where it helps the initial load.
- [angular/images] Use \`NgOptimizedImage\` (\`ngSrc\`) for images.`,
    `## Security and data
- [security/secrets] No secrets, tokens or keys in frontend code or environment files.
- [security/http] HTTP calls go through services; errors are handled; no user input concatenated into URLs without encoding.`,
    `## Accessibility
- [a11y/semantics] Interactive elements are real \`<button>\` / \`<a>\` elements, not clickable \`<div>\`s.
- [a11y/labels] Form controls have labels; icon-only buttons have \`aria-label\`; images have meaningful \`alt\`.`,
    `## Tests
- [tests/behaviour] New logic has tests that assert behaviour (rendered output, emitted values, service calls), not only "should create".
- [tests/no-focus] No \`fit\`, \`fdescribe\`, \`.only\` or skipped tests left in.`,
  ];
  return sections.join('\n\n') + '\n';
}
