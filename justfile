# Run all tests (synthetic fixtures, no real history needed)
test:
    node --test "test/*.test.mjs"

# Build your own carousel from local history
run *args:
    node skills/ai-year-in-review/scripts/review.mjs {{args}}
