// Formations › une formation › Modifier (responsable)
import { useParams } from 'react-router';
import { TrainingEditor } from '../../components/trainings/TrainingEditor';

export function TrainingEditPage() {
  const { id = '' } = useParams();
  return <TrainingEditor key={id} scope="residence" id={id} />;
}
