import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';

jest.mock('react-markdown', () => ({ children }) => <div>{children}</div>);
jest.mock('./routes/TerrainGeneratorTest', () => () => null);

beforeEach(() => {
  window.scrollTo = jest.fn();
});

test('renders the local ROM entry point and refreshed application shell', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: /return to hyrule/i })).toBeInTheDocument();
  expect(screen.getByLabelText('Choose a ROM file')).toHaveAttribute('accept', '.nes');
  expect(screen.getByText(/your rom is never uploaded/i)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /zelda ii/i })).toHaveAttribute('href', '/');
});

test('canceling ROM selection leaves the upload screen usable', () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText('Choose a ROM file'), { target: { files: [] } });
  expect(screen.getByRole('heading', { name: /bring your own rom/i })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('reports invalid ROM files instead of replacing application state', async () => {
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    render(<App />);
    fireEvent.change(screen.getByLabelText('Choose a ROM file'), {
      target: { files: [new File(['invalid'], 'invalid.nes')] }
    });
    expect(await screen.findByText(/Please choose an iNES Zelda II ROM/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /bring your own rom/i })).toBeInTheDocument();
    expect(errorLog).toHaveBeenCalled();
  } finally {
    errorLog.mockRestore();
  }
});
