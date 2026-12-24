import { getMachine, isMachineId } from "@ochoit/engine";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { StudioPage } from "@/components/studio/studio-page";

export const Route = createFileRoute("/play/$machineId")({
  // The studio is all sound, canvas and saved songs, none of which a server has.
  ssr: false,
  params: {
    parse: ({ machineId }) => {
      if (!isMachineId(machineId)) {
        throw redirect({ to: "/" });
      }

      return { machineId };
    },
  },
  head: ({ params }) => ({
    meta: [{ title: `${getMachine(params.machineId).spec.name} · Ochoit` }],
  }),
  component: PlayRoute,
});

function PlayRoute() {
  const { machineId } = Route.useParams();
  return <StudioPage key={machineId} machineId={machineId} />;
}
