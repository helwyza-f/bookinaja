import {
  buildUseCaseMetadata,
  UseCaseLanding,
} from "../_use-case/UseCaseLanding";

const SLUG = "aplikasi-kasir-cafe";

export const metadata = buildUseCaseMetadata(SLUG);

export default function Page() {
  return <UseCaseLanding slug={SLUG} />;
}
