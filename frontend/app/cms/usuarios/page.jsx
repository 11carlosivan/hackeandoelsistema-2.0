import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import Layout from '@/components/main-design/layout';
import CmsUsersPanel from '@/components/main-design/cms-users-panel';
import { getCmsSummary, getCmsUsers } from '@/lib/main-design/api';
import { buildMetadata } from '@/lib/main-design/seo';

export const metadata = buildMetadata({
  title: 'Gestor de Usuarios - CMS',
  description: 'Panel de administración de usuarios, bloqueos, contraseñas y permisos.',
  path: '/cms/usuarios',
  noIndex: true,
});

export default async function Page() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get('hes_access_token')?.value;

  if (!accessToken) {
    redirect('/iniciar-sesion?next=/cms/usuarios');
  }

  const [summary, usersResult] = await Promise.all([
    getCmsSummary(accessToken),
    getCmsUsers(accessToken, { limit: 30 }),
  ]);

  const roles = summary?.viewer?.roles || [];
  if (!roles.includes('ADMIN') && !roles.includes('SUPER_ADMIN')) {
    redirect('/cms/');
  }

  return (
    <Layout>
      <CmsUsersPanel
        initialUsers={usersResult.users || []}
        initialMeta={usersResult.meta}
        initialStats={usersResult.stats}
        accessToken={accessToken}
        currentUserId={summary?.viewer?.id}
      />
    </Layout>
  );
}
