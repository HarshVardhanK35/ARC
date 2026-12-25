# Solution

The error is `TypeError: Assignment to constant variable.` because a `const` binding cannot be reassigned. Declare it with `let` instead.

```js
let lessonsRead = 5;
lessonsRead = lessonsRead + 1;
console.log(lessonsRead);
```
