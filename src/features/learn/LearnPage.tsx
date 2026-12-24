import { useSearchParams } from 'react-router-dom';
import { PageHeader, SimBadge, Tabs } from '@/ui';
import FaultsTab from './FaultsTab';
import InstructorTab from './InstructorTab';
import LessonsTab from './LessonsTab';
import QuizzesTab from './QuizzesTab';
import ResultsTab from './ResultsTab';

const TABS = [
  { id: 'lessons', label: 'Lessons' },
  { id: 'faults', label: 'Fault finding' },
  { id: 'quizzes', label: 'Quizzes' },
  { id: 'results', label: 'My results' },
  { id: 'instructor', label: 'Instructor' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export default function LearnPage() {
  const [q, setQ] = useSearchParams();
  const tab = (TABS.find((t) => t.id === q.get('tab'))?.id ?? 'lessons') as TabId;
  return (
    <div className="space-y-3">
      <PageHeader
        title="Learning center"
        sub="Learn a system in its lesson, find hidden faults in the running hospital, check what you know, and hand in one results file. Everything stays in this browser until you download it."
        right={<SimBadge />}
      />
      <Tabs label="Learning center" tabs={[...TABS]} value={tab} onChange={(t) => setQ({ tab: t }, { replace: true })} />
      {tab === 'lessons' && <LessonsTab />}
      {tab === 'faults' && <FaultsTab />}
      {tab === 'quizzes' && <QuizzesTab />}
      {tab === 'results' && <ResultsTab />}
      {tab === 'instructor' && <InstructorTab />}
    </div>
  );
}
