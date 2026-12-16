import { getFeatureFlag } from '@/config/features';
import QueEsClient from './QueEsClient';

// Reads ENABLE_LANDING_WHY_ALONE on the server so the chosen «why» animation is
// in the first HTML — no flash of the other one. A D1 blip falls back to the
// code default («La entrevista»), logged by getFeatureFlag.
export const runtime = 'edge';

export default async function QueEsPage() {
    const alone = await getFeatureFlag('ENABLE_LANDING_WHY_ALONE');
    return <QueEsClient whyVariant={alone ? 'alone' : 'interview'} />;
}
