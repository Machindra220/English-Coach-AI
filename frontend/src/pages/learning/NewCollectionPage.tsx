import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { AddMaterialForm } from "@/components/learning/AddMaterialForm";
import { GoalForm } from "@/components/learning/GoalForm";
import { Card } from "@/components/ui/card";

export function NewCollectionPage() {
  const navigate = useNavigate();
  const [start, setStart] = useState<"material" | "goal">("material");
  return (
    <PageContainer>
      <Link to="/learning" className="mb-3 inline-block text-sm text-muted-foreground hover:text-foreground">
        ← AI Learning Studio
      </Link>
      <PageHeader title="New collection" description="Start from a book, notes, slides or a code repository, or from a goal such as learning Kubernetes." />
      <div className="mb-4">
        <SegmentedTabs
          label="Start from"
          tabs={[
            { key: "material", label: "My material" },
            { key: "goal", label: "A goal" },
          ]}
          value={start}
          onChange={setStart}
        />
      </div>
      <Card className="p-5">
        {start === "goal" ? <GoalForm onDone={(id) => navigate(`/learning/${id}`)} /> : <AddMaterialForm onDone={(id) => navigate(`/learning/${id}`)} />}
      </Card>
    </PageContainer>
  );
}
