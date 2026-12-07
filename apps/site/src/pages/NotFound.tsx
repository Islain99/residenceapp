import { Container } from '../components/Blocks';
import { SiteLink } from '../components/SiteLink';
import { useMessages } from '../i18n';

export function NotFound() {
  const m = useMessages().common.notFound;
  return (
    <section className="bg-paper pb-32 pt-[calc(var(--header-h)+6rem)]">
      <Container>
        <h1 className="display text-[clamp(2.5rem,5vw,4rem)] text-navy">{m.title}</h1>
        <p className="lede mt-5 max-w-xl text-stone">{m.body}</p>
        <SiteLink page="home" className="btn btn-navy mt-9">{m.back}</SiteLink>
      </Container>
    </section>
  );
}
