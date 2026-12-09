import { Link } from "react-router-dom";
import { PageContainer } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";

export function NotFoundPage() {
  return (
    <PageContainer>
      <div className="flex flex-col items-center gap-3 py-20 text-center">
        <h1 className="text-xl font-semibold">Page not found</h1>
        <p className="text-sm text-muted-foreground">This page doesn't exist or isn't available yet.</p>
        <Button asChild variant="secondary">
          <Link to="/">Back to dashboard</Link>
        </Button>
      </div>
    </PageContainer>
  );
}
