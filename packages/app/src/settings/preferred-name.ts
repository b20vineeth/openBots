import { Schema } from "effect"

export const preferredNameMaxLength = 50

// Onboarding and Settings both decode through this, so stored and typed names follow the same rules. Checks run on
// the trimmed value and count code points, so Unicode names get the full length.
export const preferredNameSchema = Schema.Trim.pipe(
  Schema.check(Schema.isMinLength(1, { message: "Enter a preferred name." })),
  Schema.check(
    Schema.makeFilter((name: string) => [...name].length <= preferredNameMaxLength, {
      message: `Use ${preferredNameMaxLength} characters or fewer.`,
    }),
  ),
  Schema.check(
    Schema.makeFilter((name: string) => !/\p{Cc}/u.test(name), {
      message: "Remove control characters from the preferred name.",
    }),
  ),
)
