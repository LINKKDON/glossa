## 改动说明

<!-- 改了什么、为什么改；涉及网站规则时附上测试过的页面地址 -->

## 检查清单

- [ ] 只改 `src/`，`dist/glossa.user.js` 由 `node scripts/build.js` 重新生成（不要手改 dist）
- [ ] `node scripts/build.js --check` 通过
- [ ] `pnpm run lint` 通过
- [ ] `node --test` 通过
- [ ] 需要发布时已提高 `src/meta.js` 里的 `@version`，并更新 `CHANGELOG.md`
